/**
 * proctoring.worker.js  (classic IIFE worker — built with vite worker.format: 'iife')
 *
 * WHY importScripts IS USED HERE:
 * ─────────────────────────────────────────────────────────────────────────────
 * MediaPipe's WASM loader (vision_wasm_internal.js) assigns `ModuleFactory`
 * and `custom_dbg` onto the global scope of whichever script loaded it.
 * When Vite pre-bundles @mediapipe/tasks-vision as an ESM and then wraps it
 * in an IIFE worker, Rollup moves all the module-level globals into the
 * factory-function closure — they never reach `globalThis`, so every call
 * throws "ModuleFactory not set".
 *
 * The only correct fix is to load the MediaPipe *CDN bundle* via
 * importScripts(), which executes in the worker's true global scope and lets
 * `ModuleFactory` land exactly where the runtime expects it.
 *
 * MESSAGE PROTOCOL
 * ─────────────────────────────────────────────────────────────────────────────
 *   in   { type: 'init' }
 *   out  { type: 'models_ready' }
 *   out  { type: 'models_failed', error: string }
 *   in   { type: 'detect', data: { bitmap: ImageBitmap, timestamp: number } }
 *   out  { type: 'detect_result', timestamp, data: FrameFeatures }
 *   out  { type: 'detect_error',  timestamp, error: string }
 */

/* ── CDN URLs ──────────────────────────────────────────────────────────────── */
// Use the REAL published UMD bundle (not jsDelivr's synthetic "+esm" transform).
// This must be loaded with importScripts() so MediaPipe's internal WASM loader
// runs in the worker's true global scope and sets `ModuleFactory` correctly.
const MP_BUNDLE_SCRIPT_URL = '/vision_bundle.js';

// Local WASM directory (served from public/wasm/)
const WASM_BASE = '/wasm';

const MODEL_URLS = {
  faceLandmarker:
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  objectDetector:
    'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',
};

const OBJECT_DETECTOR_SCORE_THRESHOLD = 0.18;

const LANDMARK = {
  NOSE_TIP: 1,
  FOREHEAD: 10,
  CHIN: 152,
  EYE_OUTER_LEFT: 33,
  EYE_OUTER_RIGHT: 263,
  LIP_UPPER: 13,
  LIP_LOWER: 14,
  EAR_LEFT: 234,
  EAR_RIGHT: 454,
};

/* ── State ─────────────────────────────────────────────────────────────────── */
let faceLandmarker = null;
let objectDetector = null;
let modelsLoaded = false;
let stationaryBoxes = []; // tracks stationary desk objects: [{ x, y, count }]
let candidatePos = { x: 0.5, y: 0.45, width: 0.25, found: false };

/* ── Helpers ───────────────────────────────────────────────────────────────── */
function faceBoxWidth(landmarks) {
  if (!landmarks?.length) return 0;
  let minX = Infinity, maxX = -Infinity;
  for (const p of landmarks) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
  }
  return maxX - minX;
}

function getFaceBoundingBox(landmarks) {
  if (!landmarks?.length) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of landmarks) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX, maxX, minY, maxY,
    width: maxX - minX,
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

function computeHeadPose(landmarks) {
  if (!landmarks || landmarks.length < 468) return { yaw: 0, pitch: 0 };
  const nose     = landmarks[LANDMARK.NOSE_TIP];
  const forehead = landmarks[LANDMARK.FOREHEAD];
  const chin     = landmarks[LANDMARK.CHIN];
  const eyeL     = landmarks[LANDMARK.EYE_OUTER_LEFT];
  const eyeR     = landmarks[LANDMARK.EYE_OUTER_RIGHT];
  if (!nose || !forehead || !chin || !eyeL || !eyeR) return { yaw: 0, pitch: 0 };

  const dL  = Math.abs(nose.x - eyeL.x);
  const dR  = Math.abs(nose.x - eyeR.x);
  const yaw = (dL - dR) / (dL + dR || 1);

  const dUp    = Math.abs(nose.y - forehead.y);
  const dDown  = Math.abs(chin.y  - nose.y);
  const pitch  = (dDown - dUp) / (dDown + dUp || 1);

  return { yaw, pitch };
}

function blendshapeScorer(categories) {
  return (name) => categories?.find((b) => b.categoryName === name)?.score ?? 0;
}

// Bounding box IoU helper for competitor object suppression
function computeIoU(boxA, boxB) {
  if (!boxA || !boxB) return 0;
  const xA = Math.max(boxA.originX, boxB.originX);
  const yA = Math.max(boxA.originY, boxB.originY);
  const xB = Math.min(boxA.originX + boxA.width, boxB.originX + boxB.width);
  const yB = Math.min(boxA.originY + boxA.height, boxB.originY + boxB.height);

  const interWidth = Math.max(0, xB - xA);
  const interHeight = Math.max(0, yB - yA);
  const interArea = interWidth * interHeight;

  const areaA = boxA.width * boxA.height;
  const areaB = boxB.width * boxB.height;
  const unionArea = areaA + areaB - interArea;

  return unionArea > 0 ? interArea / unionArea : 0;
}

function extractPhoneCandidates(detections, faceLandmarks, bitmap, pose) {
  const candidates = [];
  const nextStationary = [];

  for (const d of detections) {
    if (!d.boundingBox || !bitmap) continue;

    const cats = d.categories ?? [];
    if (cats.length === 0) continue;

    const cellCat = cats.find(c => {
      const name = (c.categoryName || '').toLowerCase();
      return name.includes('cell phone') || name === 'phone' || name.includes('mobile');
    });

    const mouseCat = cats.find(c => (c.categoryName || '').toLowerCase().includes('mouse'));
    const cupCat = cats.find(c => ['cup', 'bottle', 'mug', 'wine glass', 'bowl'].some(k => (c.categoryName || '').toLowerCase().includes(k)));
    const remoteCat = cats.find(c => (c.categoryName || '').toLowerCase().includes('remote'));
    const laptopCat = cats.find(c => ['laptop', 'keyboard', 'tv', 'monitor'].some(k => (c.categoryName || '').toLowerCase().includes(k)));
    const bookCat = cats.find(c => (c.categoryName || '').toLowerCase().includes('book'));

    const cellScore = cellCat?.score || 0;
    const remoteScore = remoteCat?.score || 0;

    // Geometry calculations
    const boxW = d.boundingBox.width;
    const boxH = d.boundingBox.height;
    const boxAreaNorm = (boxW * boxH) / (bitmap.width * bitmap.height);
    const boxWidthNorm = boxW / bitmap.width;
    const boxHeightNorm = boxH / bitmap.height;
    const boxMaxDim = Math.max(boxWidthNorm, boxHeightNorm);
    const centerNormX = (d.boundingBox.originX + boxW / 2) / bitmap.width;
    const centerNormY = (d.boundingBox.originY + boxH / 2) / bitmap.height;

    // Discard tiny noise specks (< 0.7% frame area or < 2.5% dimensions)
    if (boxAreaNorm < 0.007 || (boxWidthNorm < 0.025 && boxHeightNorm < 0.025)) continue;

    // Discard oversized background / full-frame artifacts
    if (boxAreaNorm > 0.65) continue;

    // Aspect ratio:
    // Smartphones from front, back, portrait, landscape, or tilted at 45 deg: 1.0 to 2.65.
    // Extremely narrow sticks (> 2.75) are TV remotes, pens, cables, or monitor bezels.
    const aspectRatio = Math.max(boxW, boxH) / Math.max(1, Math.min(boxW, boxH));
    if (aspectRatio > 2.75) continue;

    // 1. Strict Competitor Class Rejection:
    // A. Computer mouse rejection:
    // A mouse rests on the desk (centerNormY > 0.65). If mouseCat is detected on the desk, discard!
    if (mouseCat && centerNormY > 0.65 && mouseCat.score >= 0.20 && mouseCat.score >= (cellScore - 0.08)) {
      continue;
    }

    // B. Cup, mug, water bottle rejection:
    if (cupCat && cupCat.score >= 0.25 && cupCat.score > cellScore) {
      continue;
    }

    // C. Laptop, keyboard, monitor rejection:
    if (laptopCat && laptopCat.score >= 0.35) continue;
    if (
      d.boundingBox.originY + boxH >= bitmap.height * 0.92 &&
      boxWidthNorm > 0.38 &&
      !(cellCat && cellScore >= 0.45 && aspectRatio <= 2.45 && boxWidthNorm < 0.55)
    ) {
      continue; // candidate's laptop chassis
    }

    // D. Large textbooks / binders:
    if (bookCat && bookCat.score >= 0.45 && boxAreaNorm > 0.08) continue;

    // 2. Stationary Desk Object Suppression:
    // Computer mice, mouse pads, desk stands, chargers, stationery sit motionless on the desk.
    // Never suppress a confident explicit "cell phone" detection (e.g. phone propped on a stand).
    const prevMatch = stationaryBoxes.find(b => Math.hypot(centerNormX - b.x, centerNormY - b.y) < 0.025);
    const staticCount = prevMatch ? prevMatch.count + 1 : 1;
    nextStationary.push({ x: centerNormX, y: centerNormY, count: staticCount });

    const isConfidentCellPhone = Boolean(cellCat && cellScore >= 0.40);
    if (
      !isConfidentCellPhone &&
      centerNormY > 0.65 &&
      (centerNormX < 0.35 || centerNormX > 0.65) &&
      staticCount >= 4
    ) {
      continue;
    }

    // 3. Facial Relative Geometry (Eyeglasses, Earbuds, Bare Hands on Chin)
    if (faceLandmarks && faceLandmarks.length >= 468) {
      const forehead = faceLandmarks[LANDMARK.FOREHEAD];
      const chin = faceLandmarks[LANDMARK.CHIN];
      const faceHeight = (forehead && chin) ? Math.max(0.12, Math.abs(chin.y - forehead.y)) : 0.20;
      const noseTip = faceLandmarks[LANDMARK.NOSE_TIP];
      const eyeL = faceLandmarks[LANDMARK.EYE_OUTER_LEFT];
      const eyeR = faceLandmarks[LANDMARK.EYE_OUTER_RIGHT];
      const earLeft = faceLandmarks[LANDMARK.EAR_LEFT];
      const earRight = faceLandmarks[LANDMARK.EAR_RIGHT];

      // A. Bare Hand / Fist Resting on Chin (Candidate resting head on hand while thinking)
      if (chin) {
        const distToChin = Math.hypot(centerNormX - chin.x, centerNormY - chin.y);
        if (distToChin < faceHeight * 0.22 && boxAreaNorm < 0.035 && cellScore < 0.60) {
          continue; // Resting chin on bare fist/hand
        }
      }

      // B. Eyeglasses / Spectacles suppression (bridge of nose between eyes)
      if (noseTip && eyeL && eyeR) {
        const eyeCenterY = (eyeL.y + eyeR.y) / 2;
        const eyeCenterX = (eyeL.x + eyeR.x) / 2;
        const distToGlasses = Math.hypot(centerNormX - eyeCenterX, centerNormY - eyeCenterY);
        if (distToGlasses < faceHeight * 0.22 && boxHeightNorm < faceHeight * 0.28 && cellScore < 0.65) {
          continue; // Spectacles frames false positive
        }
      }

      // C. Earbuds suppression (AirPods, tiny in-ear audio devices)
      const distToEarL = earLeft ? Math.hypot(centerNormX - earLeft.x, centerNormY - earLeft.y) : Infinity;
      const distToEarR = earRight ? Math.hypot(centerNormX - earRight.x, centerNormY - earRight.y) : Infinity;
      const minDistToEar = Math.min(distToEarL, distToEarR);

      if (minDistToEar < faceHeight * 0.35) {
        // Real phone held to ear is large and covers cheek/jaw (>= 32% face height).
        // Tiny in-ear earbud artifacts are compact (< 28% face height and < 2.5% frame area).
        if (boxMaxDim < faceHeight * 0.28 && boxAreaNorm < 0.025 && cellScore < 0.55) {
          continue; // Suppressed: earbud artifact
        }
      }
    }

    // 4. Smartphone Classification: Front, Back, Tilted, Landscape, Portrait
    // Case A: Model explicitly classifies as "cell phone" (front, screen, edges, tilted)
    let finalPhoneScore = 0;
    if (cellCat && cellScore >= 0.20) {
      finalPhoneScore = cellScore;
    }

    // Case B: Back of phone / phone case / matte back without screen
    // COCO sometimes predicts "remote" for handheld phone backs without an active screen.
    // Require stronger confidence and strict smartphone dimensions to avoid remote/wallet false positives.
    if (
      remoteCat &&
      (remoteScore >= 0.42 || (remoteScore >= 0.30 && cellScore >= 0.12)) &&
      aspectRatio >= 1.25 &&
      aspectRatio <= 2.45 &&
      boxAreaNorm >= 0.015 &&
      boxAreaNorm <= 0.30
    ) {
      const scaledRemote = remoteScore * 0.78;
      if (scaledRemote > finalPhoneScore) {
        finalPhoneScore = scaledRemote;
      }
    }

    if (finalPhoneScore >= 0.20) {
      candidates.push({
        score: finalPhoneScore,
        label: 'cell phone',
        boundingBox: d.boundingBox,
      });
    }
  }

  stationaryBoxes = nextStationary;
  return candidates.sort((a, b) => b.score - a.score);
}

function computeMouthOpenness(landmarks) {
  if (!landmarks || landmarks.length < 468) return 0;
  const upper    = landmarks[LANDMARK.LIP_UPPER];
  const lower    = landmarks[LANDMARK.LIP_LOWER];
  const forehead = landmarks[LANDMARK.FOREHEAD];
  const chin     = landmarks[LANDMARK.CHIN];
  if (!upper || !lower || !forehead || !chin) return 0;
  const lipGap    = Math.abs(lower.y - upper.y);
  const faceHeight = Math.abs(chin.y - forehead.y) || 0.01;
  return Math.min(1, lipGap / faceHeight);
}

function extractFrameFeatures(bitmap) {
  const faceResult   = faceLandmarker.detect(bitmap);
  const objectResult = objectDetector.detect(bitmap);

  const rawFaceLandmarks   = faceResult.faceLandmarks   ?? [];
  const rawFaceBlendshapes = faceResult.faceBlendshapes ?? [];

  // Identify true candidate face vs secondary faces / reflections / handheld screens:
  let candidateIndex = 0;
  const faceBoxes = rawFaceLandmarks.map((lm, idx) => ({
    idx,
    landmarks: lm,
    box: getFaceBoundingBox(lm),
  }));

  if (faceBoxes.length === 1) {
    candidateIndex = 0;
    const b = faceBoxes[0].box;
    if (b) {
      candidatePos = { x: b.centerX, y: b.centerY, width: b.width, found: true };
    }
  } else if (faceBoxes.length > 1) {
    // Score each face: true candidate is centered in the upper frame (0.20 < x < 0.80, y < 0.60)
    // and closest to the established candidate position
    let bestScore = -Infinity;
    faceBoxes.forEach((fb, i) => {
      const b = fb.box;
      if (!b) return;
      let s = b.width * 1.5;
      if (candidatePos.found) {
        const dist = Math.hypot(b.centerX - candidatePos.x, b.centerY - candidatePos.y);
        s -= dist * 2.0;
      } else {
        const distFromCenter = Math.hypot(b.centerX - 0.5, b.centerY - 0.42);
        s -= distFromCenter * 1.2;
      }
      if (b.centerY > 0.55) s -= 1.5;
      if (s > bestScore) {
        bestScore = s;
        candidateIndex = i;
      }
    });

    const chosenBox = faceBoxes[candidateIndex]?.box;
    if (chosenBox && chosenBox.centerY <= 0.60) {
      candidatePos.x = candidatePos.x * 0.8 + chosenBox.centerX * 0.2;
      candidatePos.y = candidatePos.y * 0.8 + chosenBox.centerY * 0.2;
      candidatePos.width = candidatePos.width * 0.8 + chosenBox.width * 0.2;
      candidatePos.found = true;
    }
  }

  const candidateFace = faceBoxes[candidateIndex]?.landmarks || null;
  const candidateBox  = faceBoxes[candidateIndex]?.box || null;
  const candidateBlendshapes = faceBoxes[candidateIndex] ? rawFaceBlendshapes[faceBoxes[candidateIndex].idx] : null;

  const score = blendshapeScorer(candidateBlendshapes?.categories);
  const pose  = computeHeadPose(candidateFace);

  const primaryFaceWidth = candidateBox?.width || (candidateFace ? faceBoxWidth(candidateFace) : 0);

  // Extract phone detections
  const phoneCandidates = extractPhoneCandidates(objectResult.detections ?? [], candidateFace, bitmap, pose);

  // Check secondary faces:
  // Distinguish real human in room vs face on phone screen / photo / reflection
  const secondaryFaceWidths = [];
  const secondaryFaceBoxes = faceBoxes.filter((_, i) => i !== candidateIndex);

  for (const sf of secondaryFaceBoxes) {
    const sfBox = sf.box;
    const lm = sf.landmarks;
    const nose = lm[LANDMARK.NOSE_TIP];
    const chin = candidateFace ? candidateFace[LANDMARK.CHIN] : null;

    let isFaceOnPhone = false;
    let overlapsDetectedPhone = false;

    // A. Direct overlap with ANY detected phone bounding box
    for (const phone of phoneCandidates) {
      if (phone.boundingBox && bitmap && sfBox) {
        const pMinX = (phone.boundingBox.originX - 25) / bitmap.width;
        const pMinY = (phone.boundingBox.originY - 25) / bitmap.height;
        const pMaxX = (phone.boundingBox.originX + phone.boundingBox.width + 25) / bitmap.width;
        const pMaxY = (phone.boundingBox.originY + phone.boundingBox.height + 25) / bitmap.height;

        if (sfBox.centerX >= pMinX && sfBox.centerX <= pMaxX && sfBox.centerY >= pMinY && sfBox.centerY <= pMaxY) {
          isFaceOnPhone = true;
          overlapsDetectedPhone = true;
          break;
        }
      }
    }

    const isCompactFace = Boolean(sfBox && candidateBox && sfBox.width < candidateBox.width * 0.55);

    // B. Compact face held clearly below candidate's chin (phone screen held in hand/lap)
    if (!isFaceOnPhone && chin && sfBox && candidateBox && (phoneCandidates.length > 0 || isCompactFace)) {
      if (sfBox.centerY > chin.y + candidateBox.height * 0.15 || (nose && nose.y > chin.y + candidateBox.height * 0.15)) {
        isFaceOnPhone = true;
      }
    }

    // C. Compact face held right against Candidate's Ear / Cheek
    if (!isFaceOnPhone && candidateFace && sfBox && (phoneCandidates.length > 0 || isCompactFace)) {
      const earL = candidateFace[LANDMARK.EAR_LEFT];
      const earR = candidateFace[LANDMARK.EAR_RIGHT];
      const candHeight = candidateBox ? candidateBox.height : 0.25;
      const dL = earL ? Math.hypot(sfBox.centerX - earL.x, sfBox.centerY - earL.y) : Infinity;
      const dR = earR ? Math.hypot(sfBox.centerX - earR.x, sfBox.centerY - earR.y) : Infinity;
      if (Math.min(dL, dR) < candHeight * 0.55) {
        isFaceOnPhone = true;
      }
    }

    // D. If ANY phone candidate is already detected in the frame, a secondary face is on that device
    if (!isFaceOnPhone && phoneCandidates.length > 0) {
      isFaceOnPhone = true;
    }

    if (isFaceOnPhone) {
      // Boost strongly when corroborated by ObjectDetector; otherwise use moderate score for multi-frame confirmation
      const synthesizedScore = overlapsDetectedPhone || phoneCandidates.length > 0 ? 0.85 : 0.45;
      if (!phoneCandidates.some(p => p.score >= synthesizedScore)) {
        phoneCandidates.push({
          score: synthesizedScore,
          label: 'cell phone (screen face detected)',
          boundingBox: sfBox && bitmap ? {
            originX: Math.max(0, sfBox.minX * bitmap.width),
            originY: Math.max(0, sfBox.minY * bitmap.height),
            width: sfBox.width * bitmap.width,
            height: sfBox.height * bitmap.height,
          } : null,
        });
      }
    } else {
      // Genuine second person in the room (standing/sitting upright beside/behind candidate)
      secondaryFaceWidths.push(sfBox ? sfBox.width : faceBoxWidth(lm));
    }
  }

  const blendshapeJawOpen  = score('jawOpen');
  const geometricJawOpen   = computeMouthOpenness(candidateFace);
  const jawOpenScore       = Math.max(blendshapeJawOpen, geometricJawOpen * 0.7);

  const effectiveFaceCount = candidateFace ? (1 + secondaryFaceWidths.length) : 0;

  return {
    faceCount: effectiveFaceCount,
    primaryFaceWidth,
    secondaryFaceWidths,
    headYaw: pose.yaw,
    headPitch: pose.pitch,
    eyeLook: {
      outRight:  score('eyeLookOutRight'),
      outLeft:   score('eyeLookOutLeft'),
      inRight:   score('eyeLookInRight'),
      inLeft:    score('eyeLookInLeft'),
      upRight:   score('eyeLookUpRight'),
      upLeft:    score('eyeLookUpLeft'),
      downRight: score('eyeLookDownRight'),
      downLeft:  score('eyeLookDownLeft'),
    },
    phoneCandidates,
    jawOpenScore,
  };
}

/* ── Model loading ─────────────────────────────────────────────────────────── */
async function loadModels() {
  // Synchronous, executes in the worker's real global scope — this is what lets
  // MediaPipe's internal importScripts() call (triggered later, inside
  // createFromOptions) correctly set `self.ModuleFactory`.
  importScripts(MP_BUNDLE_SCRIPT_URL);

  // The UMD bundle attaches its exports to a global namespace. Detect whichever
  // one is actually present rather than hard-coding a name that might not match
  // this exact build.
  const ns =
    self.vision ||
    self.MediapipeTasksVision ||
    (self.FilesetResolver && self.FaceLandmarker && self.ObjectDetector ? self : null);

  if (!ns || !ns.FilesetResolver || !ns.FaceLandmarker || !ns.ObjectDetector) {
    // If you land here: open devtools in the worker context and run
    // console.log(Object.keys(self)) right after this importScripts call,
    // find the object holding FaceLandmarker/ObjectDetector/FilesetResolver,
    // and add its name to the `ns` lookup above.
    throw new Error(
      '[proctoring.worker] vision_bundle.js loaded but expected classes were not found on self.'
    );
  }

  const { FaceLandmarker, ObjectDetector, FilesetResolver } = ns;

  const vision = await FilesetResolver.forVisionTasks(WASM_BASE);

  faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: MODEL_URLS.faceLandmarker,
      delegate: 'CPU',
    },
    outputFaceBlendshapes: true,
    runningMode: 'IMAGE',
    numFaces: 4,
    minFaceDetectionConfidence: 0.30,
    minFacePresenceConfidence:  0.30,
    minTrackingConfidence:      0.30,
  });

  objectDetector = await ObjectDetector.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: MODEL_URLS.objectDetector,
      delegate: 'CPU',
    },
    runningMode: 'IMAGE',
    scoreThreshold: OBJECT_DETECTOR_SCORE_THRESHOLD,
  });
}

/* ── Message handler ───────────────────────────────────────────────────────── */
self.onmessage = async (event) => {
  const { type, data } = event.data ?? {};

  if (type === 'init') {
    try {
      await loadModels();
      modelsLoaded = true;
      self.postMessage({ type: 'models_ready' });
    } catch (err) {
      modelsLoaded = false;
      self.postMessage({ type: 'models_failed', error: err?.message ?? String(err) });
    }
    return;
  }

  if (type === 'detect') {
    const { bitmap, timestamp } = data;

    if (!modelsLoaded) {
      bitmap.close();
      return;
    }

    try {
      const features = extractFrameFeatures(bitmap);
      self.postMessage({ type: 'detect_result', timestamp, data: features });
    } catch (err) {
      self.postMessage({ type: 'detect_error', timestamp, error: err?.message ?? String(err) });
    } finally {
      bitmap.close();
    }
  }
};
