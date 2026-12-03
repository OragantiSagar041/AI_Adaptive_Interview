import { useState, useEffect, useRef } from 'react'
import Swal from 'sweetalert2'
import api from '../../utils/api'
import { useProctoring } from '../../hooks/useProctoring'
import { useScreenshotProtection } from '../../hooks/useScreenshotProtection'
import { useExamSecurity } from '../../hooks/useExamSecurity'
import useCandidateWebRTC from '../../hooks/useCandidateWebRTC'

export const useInterviewSecurity = ({
  sessionId,
  interviewIdRef,
  sessionDetailRef,
  videoPreviewRef,
  mediaStreamRef,
  screenStreamRef,
  isDisclaimerAccepted,
  showAllSet,
  loading,
  currentQuestion,
  currentQuestionIndex,
  questions,
  isRoundTwo,
  interviewType,
  monitoringToken,
  behavioralStatsRef,
  globalFaceAlertsRef,
  noiseAlertCountRef,
  handleSubmitInterview,
  isSubmittingRef,
  audioRmsRef,
  lipSyncStreakRef,
  lipSyncCooldownRef,
  isTTSPlayingRef,
  isSpeechRecordingRef
}) => {
  // Proctoring/Recording states
  const [proctoringAlert, setProctoringAlert] = useState('')
  const [securityMessage, setSecurityMessage] = useState('')
  const proctoringAlertTimeoutRef = useRef(null)
  const securityMessageTimeoutRef = useRef(null)

  const [faceAlertCount, setFaceAlertCount] = useState(0)
  const [noiseAlertCount, setNoiseAlertCount] = useState(0)
  const [showNoiseBanner, setShowNoiseBanner] = useState(false)
  const [fullscreenWarning, setFullscreenWarning] = useState(false)
  const [screenShareWarning, setScreenShareWarning] = useState(false)
  const [screenShareViolations, setScreenShareViolations] = useState(0)

  useEffect(() => {
    return () => {
      if (proctoringAlertTimeoutRef.current) clearTimeout(proctoringAlertTimeoutRef.current)
      if (securityMessageTimeoutRef.current) clearTimeout(securityMessageTimeoutRef.current)
    }
  }, [])

  // Fullscreen enforcement
  useEffect(() => {
    if (!isDisclaimerAccepted) return

    const isFullscreenActive = () => {
      return !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      )
    }

    const checkFullscreen = () => {
      if (!isFullscreenActive()) {
        setFullscreenWarning(true)
      } else {
        setFullscreenWarning(false)
      }
    }

    // Immediately verify fullscreen state upon disclaimer acceptance / mount
    checkFullscreen()

    document.addEventListener('fullscreenchange', checkFullscreen)
    document.addEventListener('webkitfullscreenchange', checkFullscreen)
    document.addEventListener('mozfullscreenchange', checkFullscreen)
    document.addEventListener('MSFullscreenChange', checkFullscreen)

    return () => {
      document.removeEventListener('fullscreenchange', checkFullscreen)
      document.removeEventListener('webkitfullscreenchange', checkFullscreen)
      document.removeEventListener('mozfullscreenchange', checkFullscreen)
      document.removeEventListener('MSFullscreenChange', checkFullscreen)
    }
  }, [isDisclaimerAccepted])

  const enableFullscreen = async () => {
    const elem = document.documentElement
    try {
      if (elem.requestFullscreen) {
        await elem.requestFullscreen()
      } else if (elem.webkitRequestFullscreen) {
        await elem.webkitRequestFullscreen()
      } else if (elem.mozRequestFullScreen) {
        await elem.mozRequestFullScreen()
      } else if (elem.msRequestFullscreen) {
        await elem.msRequestFullscreen()
      }
      setFullscreenWarning(false)
    } catch (err) {
      console.warn("[FULLSCREEN] Request error:", err)
      const isFullscreen = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      )
      if (!isFullscreen) {
        setFullscreenWarning(true)
      }
    }
  }

  const handleScreenShareStop = () => {
    if (behavioralStatsRef?.current) behavioralStatsRef.current.tabSwitches += 1
    setScreenShareViolations(prev => {
      const next = prev + 1
      if (next >= 3) {
        setScreenShareWarning(false)
        if (typeof document !== 'undefined') {
          const banner = document.getElementById('proctoring-cast-warning-banner')
          if (banner) banner.remove()
        }
        Swal.fire({
          title: 'Interview Terminated',
          text: 'Screen sharing was stopped 3 times. Your responses have been saved.',
          icon: 'error',
          background: '#161c2d',
          color: '#fff',
          width: '460px',
          confirmButtonText: 'Close Interview',
          allowOutsideClick: false,
          allowEscapeKey: false,
          customClass: {
            container: '!z-[99999]',
            popup: 'border border-white/10 rounded-2xl shadow-2xl z-[99999]',
            title: 'text-xl font-bold text-white',
            htmlContainer: 'text-slate-300 text-sm',
            confirmButton: 'bg-red-500 hover:bg-red-600 text-white rounded-full px-6 py-2.5 font-semibold text-sm cursor-pointer border-none outline-none'
          },
          buttonsStyling: false
        })
        if (handleSubmitInterview) handleSubmitInterview(true, 'Terminated: Screen Sharing Stopped 3 Times')
      } else {
        setScreenShareWarning(true)
      }
      return next
    })
  }

  const lastAlertTimeRef = useRef({})

  const recordAlertMetric = async (type, details = '', strikeNumber = null) => {
    const isScreenCastType = type === 'screen_casting' || type === 'screen_share_detected' || type === 'screen_recording' || type === 'multiple_displays' || type === 'screenshare_stopped'
    const now = Date.now()
    if (!isScreenCastType && lastAlertTimeRef.current[type] && (now - lastAlertTimeRef.current[type] < 5000)) {
      return false // Throttle non-screen alert types to once every 5 seconds
    }
    lastAlertTimeRef.current[type] = now

    const ts = new Date().toISOString()

    try {
      await api.post('/proctoring/violation', {
        interview_id: interviewIdRef.current || '',
        candidate_id: sessionDetailRef.current?.candidate_id || '',
        violation_type: type,
        details: details || type,
        timestamp: ts,
      })
    } catch (e) {
      if (interviewIdRef.current) {
        try {
          await api.post(`/session/${interviewIdRef.current}/violation`, {
            type,
            count: 1,
            timestamp: ts,
            details: details || type,
          })
        } catch (e2) {
          console.warn('Failed to log violation to backend', e2)
        }
      }
    }

    if (type === 'noise_alert') {
      if (noiseAlertCountRef?.current >= 25) {
        Swal.fire({
          title: 'Interview Terminated',
          text: `Your interview has been automatically submitted because you exceeded the maximum allowed background noise alerts (25).`,
          icon: 'error',
          background: '#161c2d',
          color: '#fff',
          width: '460px',
          confirmButtonText: 'Close Interview',
          allowOutsideClick: false,
          allowEscapeKey: false,
          customClass: {
            container: '!z-[99999]',
            popup: 'border border-white/10 rounded-2xl shadow-2xl z-[99999]',
            title: 'text-xl font-bold text-white',
            htmlContainer: 'text-slate-300 text-sm',
            confirmButton: 'bg-red-500 hover:bg-red-600 text-white rounded-full px-6 py-2.5 font-semibold text-sm cursor-pointer border-none outline-none'
          },
          buttonsStyling: false
        }).then(() => {
          if (handleSubmitInterview) handleSubmitInterview(true, "Terminated: Exceeded Background Noise Alerts (25)")
        })
      }
    } else if (type === 'tab_switch') {
      if (behavioralStatsRef?.current) behavioralStatsRef.current.tabSwitches += 1
    } else if (
      type === 'screen_casting' ||
      type === 'screen_share_detected' ||
      type === 'screen_recording' ||
      type === 'screenshare_stopped'
    ) {
      if (behavioralStatsRef?.current) behavioralStatsRef.current.tabSwitches += 1
      setScreenShareViolations(prev => {
        const next = typeof strikeNumber === 'number' ? strikeNumber : (prev + 1)
        if (next >= 3) {
          setScreenShareWarning(false)
          if (typeof document !== 'undefined') {
            const banner = document.getElementById('proctoring-cast-warning-banner')
            if (banner) banner.remove()
          }
          Swal.fire({
            title: 'Interview Terminated',
            text: details || `Screen casting, mirroring, or remote screen sharing is strictly prohibited during the interview.`,
            icon: 'error',
            background: '#161c2d',
            color: '#fff',
            width: '460px',
            confirmButtonText: 'Close Interview',
            allowOutsideClick: false,
            allowEscapeKey: false,
            customClass: {
              popup: 'border border-white/10 rounded-2xl shadow-2xl z-[99999]',
              title: 'text-xl font-bold text-white',
              htmlContainer: 'text-slate-300 text-sm',
              confirmButton: 'bg-red-500 hover:bg-red-600 text-white rounded-full px-6 py-2.5 font-semibold text-sm cursor-pointer border-none outline-none'
            },
            buttonsStyling: false
          }).then(() => {
            if (handleSubmitInterview) handleSubmitInterview(true, `Terminated: Active Screen Casting/Sharing (${details || type})`)
          })
        }
        return next
      })
    } else if (
      type === 'window_blur' ||
      type === 'devtools_open' ||
      type === 'multi_monitor' ||
      type === 'multiple_displays' ||
      type === 'clipboard_attempt' ||
      type === 'print_attempt' ||
      type === 'save_attempt' ||
      type === 'lip_sync'
    ) {
      // Advisory-only types
    } else {
      if (behavioralStatsRef?.current) behavioralStatsRef.current.faceAlerts += 1
      if (globalFaceAlertsRef) globalFaceAlertsRef.current += 1
      const count = globalFaceAlertsRef ? globalFaceAlertsRef.current : 1
      setFaceAlertCount(count)

      if (count >= 20) {
        Swal.fire({
          title: 'Interview Terminated',
          text: `Your interview has been automatically submitted because you exceeded the maximum allowed face alerts (20). Last alert reason: ${type}`,
          icon: 'error',
          background: '#161c2d',
          color: '#fff',
          confirmButtonText: 'Close Interview',
          allowOutsideClick: false,
          allowEscapeKey: false,
          customClass: {
            popup: 'border border-white/8 rounded-2xl shadow-2xl z-[99999]',
            title: 'text-xl font-bold text-white',
            htmlContainer: 'text-slate-300 text-sm',
            confirmButton: 'bg-red-500 hover:bg-red-600 text-white rounded-full px-6 py-2.5 font-semibold text-sm cursor-pointer border-none outline-none'
          },
          buttonsStyling: false
        }).then(() => {
          if (handleSubmitInterview) handleSubmitInterview(true, `Terminated: Exceeded Face Alerts (20) - Last: ${type}`)
        })
      }
    }
    return true
  }

  const proctoring = useProctoring({
    videoRef: videoPreviewRef,
    sessionId: sessionId || interviewIdRef.current,
    enabled: isDisclaimerAccepted && !showAllSet && !loading,
    maxAlerts: 999,
    onViolation: async (v) => {
      setProctoringAlert(v.message)
      if (proctoringAlertTimeoutRef.current) clearTimeout(proctoringAlertTimeoutRef.current)
      proctoringAlertTimeoutRef.current = setTimeout(() => setProctoringAlert(''), 3500)

      try {
        await recordAlertMetric(v.type, v.message, v.count)
      } catch (err) {
        console.warn('[useInterviewSecurity] metric record error:', err)
      }
    },
    onTerminate: (v) => {
      setScreenShareWarning(false)
      if (typeof document !== 'undefined') {
        const banner = document.getElementById('proctoring-cast-warning-banner')
        if (banner) banner.remove()
      }
      Swal.fire({
        title: 'Interview Terminated',
        text: v?.message || 'Screen casting, mirroring, or remote screen sharing is strictly prohibited during the interview.',
        icon: 'error',
        background: '#161c2d',
        color: '#fff',
        width: '460px',
        confirmButtonText: 'Close Interview',
        allowOutsideClick: false,
        allowEscapeKey: false,
        customClass: {
          popup: 'border border-white/10 rounded-2xl shadow-2xl z-[99999]',
          title: 'text-xl font-bold text-white',
          htmlContainer: 'text-slate-300 text-sm',
          confirmButton: 'bg-red-500 hover:bg-red-600 text-white rounded-full px-6 py-2.5 font-semibold text-sm cursor-pointer border-none outline-none'
        },
        buttonsStyling: false
      }).then(() => {
        if (handleSubmitInterview) handleSubmitInterview(true, `Terminated: Screen Casting / Mirroring (${v?.message || '3 Strikes'})`)
      })
    }
  })

  const telemetryRoundType = currentQuestion?.type === 'case_study'
    ? 'case_study'
    : (currentQuestion?.type === 'coding'
      ? 'coding'
      : (isRoundTwo
        ? (interviewType === 'Non-Technical' ? 'case_study' : 'coding')
        : 'verbal'))

  const telemetryData = {
    round_type: telemetryRoundType,
    current_question: currentQuestionIndex + 1,
    total_questions: questions?.length || 0,
    question_text: currentQuestion?.text || '',
    proctoring_alerts: screenShareViolations + noiseAlertCount + faceAlertCount + (behavioralStatsRef?.current?.tabSwitches || 0),
    proctoring_status: {
      modelsReady: proctoring.modelsReady,
      modelsFailed: proctoring.modelsFailed,
      faceVisible: proctoring.faceVisible,
      faceCount: proctoring.faceCount,
      multiFace: proctoring.multiFace,
      phoneDetected: proctoring.phoneDetected,
      eyeContactLost: proctoring.eyeContactLost,
      lastAlertType: proctoring.lastAlertType,
      screenCastingDetected: proctoring.screenCastingDetected,
      multipleDisplaysDetected: proctoring.multipleDisplaysDetected,
    },
  }

  useCandidateWebRTC(sessionId, mediaStreamRef, telemetryData, monitoringToken, screenStreamRef)

  const liveHeartbeatDataRef = useRef(null)
  useEffect(() => {
    liveHeartbeatDataRef.current = telemetryData
  }, [telemetryData])

  useEffect(() => {
    if (!sessionId || !monitoringToken) return

    const captureSnapshot = () => {
      const video = videoPreviewRef?.current
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * canvas.width))
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/jpeg', 0.55)
      } catch {
        return null
      }
    }

    let lastSnapshotAt = 0
    const sendHeartbeat = () => {
      const liveData = liveHeartbeatDataRef.current || {}
      const proctoringStatus = liveData.proctoring_status || {}
      const alertTypes = [proctoringStatus.lastAlertType].filter(Boolean)
      const nowMs = Date.now()
      const shouldCaptureSnapshot = nowMs - lastSnapshotAt >= 30000
      const snapshotPayload = shouldCaptureSnapshot ? captureSnapshot() : null
      if (snapshotPayload) lastSnapshotAt = nowMs

      api.post('/live-heartbeat', {
        link_id: sessionId,
        ...(snapshotPayload ? { snapshot_dataurl: snapshotPayload } : {}),
        current_question: liveData.current_question,
        total_questions: liveData.total_questions,
        face_visible: proctoringStatus.faceVisible,
        proctoring_alerts: liveData.proctoring_alerts || 0,
        alert_types: alertTypes,
        last_alert_type: proctoringStatus.lastAlertType || null,
        face_count: proctoringStatus.faceCount || 0,
        multi_face: !!proctoringStatus.multiFace,
        phone_detected: !!proctoringStatus.phoneDetected,
        eye_contact_lost: !!proctoringStatus.eyeContactLost,
        round_type: liveData.round_type,
      }, {
        headers: { Authorization: `Bearer ${monitoringToken}` },
      }).catch(() => { })
    }

    sendHeartbeat()
    const intervalId = setInterval(sendHeartbeat, 5000)
    return () => clearInterval(intervalId)
  }, [sessionId, monitoringToken, videoPreviewRef])

  const SCREENSHOT_ALERT_MESSAGES = {
    screenshot_shortcut: 'Screenshots are not allowed during this interview.',
  }

  useScreenshotProtection({
    enabled: isDisclaimerAccepted && !showAllSet && !isSubmittingRef?.current,
    onAttempt: async (v) => {
      const recorded = await recordAlertMetric(v.type)
      if (!recorded) return

      const message = SCREENSHOT_ALERT_MESSAGES[v.type] || 'Screenshots are not allowed during this interview.'
      setSecurityMessage(message)
      if (securityMessageTimeoutRef.current) clearTimeout(securityMessageTimeoutRef.current)
      securityMessageTimeoutRef.current = setTimeout(() => setSecurityMessage(''), 4000)
    }
  })

  const recentMouthScoresRef = useRef([])

  // Track lip sync anomaly (Calibrated: requires sustained loud voice while mouth has zero variance and is sealed shut)
  useEffect(() => {
    if (!audioRmsRef || !isDisclaimerAccepted || showAllSet || loading || isSubmittingRef?.current) return

    // Suppress lip-sync checks while AI question is being read out (TTS active) to prevent AI speaker audio bleed
    if (isTTSPlayingRef?.current) {
      if (lipSyncStreakRef) lipSyncStreakRef.current = 0
      recentMouthScoresRef.current = []
      return
    }

    // Only monitor lip sync when a single candidate face is clearly visible
    if (!proctoring.faceVisible || (proctoring.faceCount !== undefined && proctoring.faceCount !== 1)) {
      if (lipSyncStreakRef) lipSyncStreakRef.current = 0
      recentMouthScoresRef.current = []
      return
    }

    const currentJaw = Number(proctoring.jawOpenScore || 0)
    recentMouthScoresRef.current.push(currentJaw)
    if (recentMouthScoresRef.current.length > 25) recentMouthScoresRef.current.shift()

    const maxRecentMouth = Math.max(...recentMouthScoresRef.current, 0)
    const minRecentMouth = Math.min(...recentMouthScoresRef.current, 1)
    const mouthVariance = maxRecentMouth - minRecentMouth

    // Voice threshold: ambient room noise is < 0.08; genuine loud speaking voice is >= 0.12
    const isAudioActive = (audioRmsRef.current || 0) > 0.12

    // If candidate's mouth is opening (currentJaw >= 0.010 or maxRecentMouth >= 0.012),
    // or actively moving/varying (mouthVariance >= 0.004), or audio is silent -> RESET streak immediately!
    if (currentJaw >= 0.010 || maxRecentMouth >= 0.012 || mouthVariance >= 0.004 || !isAudioActive) {
      if (lipSyncStreakRef) lipSyncStreakRef.current = 0
      return
    }

    // Genuine Anomaly: Loud sustained voice in room while candidate's mouth is completely motionless & sealed shut
    const now = Date.now()
    if (now > (lipSyncCooldownRef?.current || 0)) {
      if (lipSyncStreakRef) lipSyncStreakRef.current += 1
    }

    // Require at least 22 consecutive frames (~8-9 seconds) of continuous third-party voice with completely motionless closed lips
    if (lipSyncStreakRef?.current >= 22) {
      if (lipSyncCooldownRef) lipSyncCooldownRef.current = now + 15000
      if (lipSyncStreakRef) lipSyncStreakRef.current = 0
      recentMouthScoresRef.current = []
      const alertText = 'Audio detected without matching lip movement'
      // Log proctoring alert ONLY to proctoringAlert (NOT securityMessage to prevent double pills)
      setProctoringAlert(alertText)
      if (proctoringAlertTimeoutRef.current) clearTimeout(proctoringAlertTimeoutRef.current)
      proctoringAlertTimeoutRef.current = setTimeout(() => setProctoringAlert(''), 4000)
    }
  }, [
    proctoring.jawOpenScore,
    proctoring.faceVisible,
    proctoring.faceCount,
    audioRmsRef,
    lipSyncStreakRef,
    lipSyncCooldownRef,
    isDisclaimerAccepted,
    showAllSet,
    loading,
    isSubmittingRef,
    isTTSPlayingRef,
    isSpeechRecordingRef
  ])

  useExamSecurity({
    enabled: isDisclaimerAccepted && !showAllSet && !isSubmittingRef?.current,
    onViolation: async ({ type, message }) => {
      const recorded = await recordAlertMetric(type)
      if (!recorded) return

      setSecurityMessage(message)
      if (securityMessageTimeoutRef.current) clearTimeout(securityMessageTimeoutRef.current)
      securityMessageTimeoutRef.current = setTimeout(() => setSecurityMessage(''), 4000)
    },
  })

  return {
    proctoringAlert,
    setProctoringAlert,
    securityMessage,
    setSecurityMessage,
    faceAlertCount,
    setFaceAlertCount,
    noiseAlertCount,
    setNoiseAlertCount,
    showNoiseBanner,
    setShowNoiseBanner,
    fullscreenWarning,
    setFullscreenWarning,
    screenShareWarning,
    setScreenShareWarning,
    screenShareViolations,
    setScreenShareViolations,
    enableFullscreen,
    handleScreenShareStop,
    recordAlertMetric,
    proctoring,
    modelsFailed: proctoring.modelsFailed
  }
}
