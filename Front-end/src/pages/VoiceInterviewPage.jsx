/**
 * VoiceInterviewPage.jsx — Master orchestrator
 * Micro1-style conversational AI interview with:
 *   Round 1: Verbal (conversational with AI follow-ups, chat-bubble UI)
 *   Round 2: Coding (Monaco Editor + live code sentinel)
 *   Round 3: Case Study (branching AI discussion)
 */
import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Mic, MicOff,
  CheckCircle, Video, Monitor, Info, Camera,
  AlertCircle
} from 'lucide-react'

// Internal Components
import ErrorBoundary from '../components/ErrorBoundary'
const VoiceCodingRound = React.lazy(() => import('./VoiceCodingRound'))
const VoiceCaseStudy = React.lazy(() => import('./VoiceCaseStudy'))
import { API_BASE_URL } from '../apiConfig'
import { candidateFetch, setCandidateSessionAuth, getCandidateSessionToken } from '../utils/candidateAuth'
import useCandidateWebRTC from '../hooks/useCandidateWebRTC'
import OrbAvatar from '../components/OrbAvatar'
import Swal from 'sweetalert2'
import 'sweetalert2/dist/sweetalert2.min.css'
import { RefreshCw } from 'lucide-react'
import aiVideoUrl from '../assets/ai_avatar.mp4'
import { useProctoring } from '../hooks/useProctoring'
import { useScreenshotProtection } from '../hooks/useScreenshotProtection'
import { useExamSecurity } from '../hooks/useExamSecurity'
import { useExitConfirmation } from '../hooks/useExitConfirmation'
import DeviceCheckModal from '../components/DeviceCheckModal'
import ProctoringAlerts from '../components/interview/ProctoringAlerts'

import { VOICE_TRANSLATIONS } from '../utils/voiceTranslations'
import { normalizeInterviewQuestions, unwrapInterviewPayload } from './interview/interviewPayload'

const MAX_RECORDING_BYTES_PER_STREAM = 128 * 1024 * 1024
const RECORDING_OPTIONS = { videoBitsPerSecond: 350000, audioBitsPerSecond: 48000 }

// ── Video Avatar Component ────────────────────────────────────────────────────
function VideoAvatar({ status, size = 220 }) {
  const videoRef = useRef(null)
  const candidateGlowRef = useRef(null)
  const isSpeaking = status === 'speaking'

  useEffect(() => {
    if (status !== 'listening') return
    const handleRms = (e) => {
      if (!candidateGlowRef.current) return
      const rms = e.detail
      // scale from 1.0 to 1.2 based on volume
      const scale = 1 + Math.min(rms * 1.5, 0.2)
      // opacity from 0.4 to 1.0
      const opacity = 0.4 + Math.min(rms * 2, 0.6)
      candidateGlowRef.current.style.transform = `scale(${scale})`
      candidateGlowRef.current.style.opacity = opacity
    }
    window.addEventListener('candidate_audio_rms', handleRms)
    return () => window.removeEventListener('candidate_audio_rms', handleRms)
  }, [status])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    // Always play the flowing animation
    video.play().catch(() => { })
  }, [])

  const ringColor = status === 'speaking'
    ? 'rgba(168,85,247,0.7)'
    : status === 'listening'
      ? 'rgba(16,185,129,0.6)'
      : 'rgba(99,102,241,0.35)'

  const glowColor = status === 'speaking'
    ? '0 0 50px rgba(168,85,247,0.6), 0 0 100px rgba(168,85,247,0.25)'
    : status === 'listening'
      ? '0 0 40px rgba(16,185,129,0.5), 0 0 80px rgba(16,185,129,0.2)'
      : '0 0 20px rgba(99,102,241,0.2)'

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {/* Animated ring */}
      {(status === 'speaking' || status === 'listening') && (
        <div style={{
          position: 'absolute', inset: -8,
          borderRadius: '50%',
          border: `2px solid ${ringColor}`,
          animation: status === 'speaking' ? 'vidRingSpeak 1.4s ease-in-out infinite' : 'vidRingListen 2s ease-in-out infinite alternate',
          pointerEvents: 'none',
        }} />
      )}
      {/* Dynamic Voice Visualizer Ring (Only when listening) */}
      {status === 'listening' && (
        <div ref={candidateGlowRef} style={{
          position: 'absolute', inset: -12,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(16,185,129,0.15) 0%, rgba(16,185,129,0) 70%)',
          border: '2px solid rgba(16,185,129,0.6)',
          boxShadow: '0 0 40px rgba(16,185,129,0.5)',
          pointerEvents: 'none',
          transition: 'transform 0.05s ease-out, opacity 0.05s ease-out',
          opacity: 0.4,
          transform: 'scale(1)',
          zIndex: 10
        }} />
      )}
      {/* Outer glow ring */}
      {(status === 'speaking' || status === 'listening') && (
        <div style={{
          position: 'absolute', inset: -18,
          borderRadius: '50%',
          border: `1px solid ${ringColor.replace('0.7', '0.25').replace('0.6', '0.2')}`,
          animation: status === 'speaking' ? 'vidRingSpeak 1.4s ease-in-out 0.4s infinite' : 'vidRingListen 2s ease-in-out 0.5s infinite alternate',
          pointerEvents: 'none',
        }} />
      )}
      {/* Video circle */}
      <video
        ref={videoRef}
        src={aiVideoUrl}
        loop
        autoPlay
        muted
        playsInline
        preload="auto"
        style={{
          width: size,
          height: size,
          objectFit: 'cover',
          borderRadius: '50%',
          boxShadow: glowColor,
          border: `3px solid ${ringColor}`,
          transition: 'box-shadow 0.5s ease, border-color 0.5s ease',
          display: 'block',
          background: '#0a0f1e',
        }}
      />
      {/* Overlay label */}
      {status === 'idle' && (
        <div style={{
          position: 'absolute', bottom: -4, left: '50%', transform: 'translateX(-50%)',
          background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)',
          borderRadius: 20, padding: '2px 10px', fontSize: 10, color: '#818cf8',
          fontWeight: 700, letterSpacing: '0.1em', whiteSpace: 'nowrap',
        }}>ZARA · READY</div>
      )}
    </div>
  )
}

// ── Language map ─────────────────────────────────────────────────────────────
const langMap = {
  'Hindi': 'hi-IN', 'Telugu': 'te-IN', 'Tamil': 'ta-IN',
  'Malayalam': 'ml-IN', 'Kannada': 'kn-IN', 'English': 'en-IN'
}

// Offline follow-ups removed; now utilizing the backend AI-generated follow-up pipeline.


// ── Chat Bubble ───────────────────────────────────────────────────────────────
function Bubble({ role, text, isNew }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => { setTimeout(() => setVisible(true), 50) }, [])
  return (
    <div className={`flex gap-3 mb-4 transition-all duration-500 ${role === 'user' ? 'flex-row-reverse' : ''} ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'}`}>
      {role === 'ai' ? (
        <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 overflow-hidden border-2 border-indigo-500/40">
          <video src={aiVideoUrl} autoPlay loop muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />
        </div>
      ) : (
        <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 bg-emerald-500/15 border-2 border-emerald-500/30">
          <i className="fas fa-user text-sm text-emerald-400" />
        </div>
      )}
      <div className={`max-w-[72%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${role === 'ai'
        ? 'bg-indigo-500/10 border border-indigo-500/15 text-slate-200 rounded-tl-none'
        : 'bg-emerald-500/10 border border-emerald-500/15 text-slate-200 rounded-tr-none'
        }`}>
        {role === 'ai' && <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest block mb-1">Zara</span>}
        {text}
      </div>
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function VoiceInterviewPage() {
  const { linkId } = useParams()
  const [recordingUploadSessionId] = useState(
    () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
  )

  const _sessionKey = linkId ? `voice_session_${linkId}` : null
  const _savedSession = _sessionKey ? (() => { try { return JSON.parse(sessionStorage.getItem(_sessionKey) || 'null') } catch { return null } })() : null

  //  Derive initial round + meta from sessionStorage ──────────────────────────────
  // Persisted fields: { startedAt, currentQIdx, round, answeredCount }
  // 'waiting' is restored directly so the hold-screen shows with the correct remaining time.
  // 'verbal'  is restored so the candidate skips pre_checks / intro on refresh.
  // All other rounds let the server guard (session_status=completed) handle them.
  const _savedRound = _savedSession?.round
  const _restoredRound = (_savedRound === 'verbal' || _savedRound === 'waiting')
    ? _savedRound
    : 'pre_checks'



  // Session
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [sessionDetail, setSessionDetail] = useState(null)
  const [questions, setQuestions] = useState([])
  const [codingQuestion, setCodingQuestion] = useState(null)
  const [caseStudyQuestions, setCaseStudyQuestions] = useState([])
  const [interviewId, setInterviewId] = useState('')
  const [monitoringToken, setMonitoringToken] = useState('')
  const [language, setLanguage] = useState('English')
  const [interviewType, setInterviewType] = useState('Technical')

  // Round control
  const [round, setRound] = useState(_restoredRound)
  // 'pre_checks' | 'voice_clone_setup' | 'intro' | 'verbal' | 'waiting' | 'coding' | 'case_study' | 'done'
  // 'waiting' = all questions answered, timer still running — submission blocked until countdown reaches 0
  const [permissionsGranted, setPermissionsGranted] = useState(false)
  const [showDeviceCheck, setShowDeviceCheck] = useState(false)

  // Voice Cloning
  const [voiceCloneId, setVoiceCloneId] = useState(null)   // ElevenLabs voice_id for this session
  const voiceCloneIdRef = useRef(null)
  const voiceCloningEnabledRef = useRef(false)
  const [vcStep, setVcStep] = useState('idle')             // 'idle' | 'recording' | 'uploading' | 'done' | 'error'
  const [vcError, setVcError] = useState('')
  const vcMediaRecorderRef = useRef(null)
  const vcChunksRef = useRef([])
  useEffect(() => { voiceCloneIdRef.current = voiceCloneId }, [voiceCloneId])

  // Verbal interview state
  const [chatMessages, setChatMessages] = useState([])
  const [currentQIdx, setCurrentQIdx] = useState(_savedSession?.currentQIdx || 0)
  const [aiStatus, setAiStatus] = useState('idle')
  const [transcript, setTranscript] = useState('')
  const [securityAlert, setSecurityAlert] = useState('')
  const securityAlertTimerRef = useRef(null)
  const [proctoringAlert, setProctoringAlert] = useState('')
  const proctoringAlertTimerRef = useRef(null)
  const [showNoiseBanner, setShowNoiseBanner] = useState(false)
  const showNoiseBannerTimerRef = useRef(null)
  const [securityMessage, setSecurityMessage] = useState('')
  const securityMessageTimerRef = useRef(null)
  const [interimText, setInterimText] = useState('')
  const hasSpokenThisSessionRef = useRef(false)
  const [countdown, setCountdown] = useState(0)
  const countdownRef = useRef(0)
  const [isTimeExpired, setIsTimeExpired] = useState(false)
  const isTimeExpiredRef = useRef(false)
  const [roundDuration, setRoundDuration] = useState(900)
  const [answeredCount, setAnsweredCount] = useState(_savedSession?.answeredCount || 0)
  const [isSaving, setIsSaving] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadStatusText, setUploadStatusText] = useState('')
  const prefetchedQuestionsRef = useRef([])  // background-fetched next batch
  const isPrefetchingRef = useRef(false)     // prevent duplicate fetches
  const [followUpCount, setFollowUpCount] = useState(0)  // follow-ups per question
  const [askedFollowUpsCount, setAskedFollowUpsCount] = useState(_savedSession?.askedFollowUpsCount || 0)
  const askedFollowUpsCountRef = useRef(_savedSession?.askedFollowUpsCount || 0)
  const [warningsCount, setWarningsCount] = useState(0)
  const warningsCountRef = useRef(0)
  const [proctoringState, setProctoringState] = useState({
    modelsReady: false,
    faceVisible: null,
    faceCount: 0,
    multiFace: false,
    phoneDetected: false,
    eyeContactLost: false,
    lastAlertType: ''
  })
  const integrityMetricsRef = useRef({
    reason: 'normal',
    tabSwitches: 0,
    faceAlerts: 0,
    noiseAlerts: 0,
    fullscreenExits: 0
  })
  const screenShareViolationsRef = useRef(0)
  const screenShareViolationHandlerRef = useRef(null)  // stable ref to avoid circular deps
  const usedFollowUps = useRef(new Set())
  const unclearAnswerRetryRef = useRef({ key: '', count: 0 })
  const [displayedQuestion, setDisplayedQuestion] = useState('')  // typewriter text
  const [isTyping, setIsTyping] = useState(false)              // typewriter running
  const typewriterRef = useRef(null)

  // Screen recording & WebRTC
  const mediaRecorderRef = useRef(null)
  const mediaStreamRef = useRef(null)
  const screenMimeTypeRef = useRef('video/webm')
  const recordedChunksRef = useRef([])
  const recordedBytesRef = useRef(0)
  const screenRecordingTruncatedRef = useRef(false)
  const [isRecording, setIsRecording] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false)
  const [feedbackSuccess, setFeedbackSuccess] = useState(false)
  const activeAudioRef = useRef(null)

  // Camera recording
  const cameraRecorderRef = useRef(null)
  const cameraStreamRef = useRef(null)
  const cameraMimeTypeRef = useRef('video/webm')
  const cameraChunksRef = useRef([])
  const cameraBytesRef = useRef(0)
  const cameraRecordingTruncatedRef = useRef(false)
  const candidateVideoRef = useRef(null)
  const rawScreenStreamRef = useRef(null)
  const screenAudioCtxRef = useRef(null)
  const cameraRecoveringRef = useRef(false)
  const isScreenShareModalOpenRef = useRef(false)



  // Initialize WebRTC — memoize telemetryData so useCandidateWebRTC only sees
  // a new reference when the values actually change, preventing hook re-runs on
  // every render cycle (e.g. during animation frames or state updates).
  const telemetryData = useMemo(() => ({
    round_type: ['verbal', 'coding', 'case_study'].includes(round) ? round : 'verbal',
    status: aiStatus === 'idle' ? 'online' : aiStatus,
    proctoring_alerts: warningsCount,
    proctoring_status: proctoringState,
    current_question: currentQIdx + 1,
    total_questions: questions.length || 0,
    question_text: questions[currentQIdx] ? questions[currentQIdx].question_text : ''
  }), [round, aiStatus, warningsCount, proctoringState, currentQIdx, questions])

  useCandidateWebRTC(linkId, cameraStreamRef, telemetryData, monitoringToken, mediaStreamRef)

  // Refs
  const recognitionRef = useRef(null)
  const silenceTimerRef = useRef(null)
  const isListeningRef = useRef(false)
  const currentTxRef = useRef('')
  const accumulatedTranscriptRef = useRef('')
  const currentSessionFinalRef = useRef('')
  const submittingRef = useRef(false)
  const isInterviewOverRef = useRef(false)
  const currentQIdxRef = useRef(0)
  const questionsRef = useRef([])
  const interviewIdRef = useRef('')
  const sessionDetailRef = useRef(null)
  const candidateNameRef = useRef('')
  const roundRef = useRef('pre_checks')
  const chatBottomRef = useRef(null)
  const wsRef = useRef(null)
  const wsReconnectAttemptsRef = useRef(0)  // : WS auto-reconnect counter
  const wsReconnectTimeoutRef = useRef(null)
  const heartbeatFailCountRef = useRef(0)   //  consecutive heartbeat failure counter
  const languageRef = useRef('English')
  const currentAudioRef = useRef(null)    // ← tracks active TTS audio so stopAudio() can kill it
  const isTransitioningRef = useRef(false)
  const isTTSPlayingRef = useRef(false)
  const transitionToNextRoundRef = useRef(null)
  const voiceNoiseFrameCountRef = useRef(0)
  const voiceNoiseCooldownRef = useRef(0)
  const lastCandidateVoiceTimeRef = useRef(0)
  const inactivityAlertCountRef = useRef(0)
  const lastCandidateActiveTimeRef = useRef(Date.now())

  // ── Browser online/offline detection ────────────────────────────
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const goOnline = () => setIsOnline(true)
    const goOffline = () => setIsOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])
  // Camera preview element for proctoring - must remain VISIBLE (even if small) for browser to
  // keep decoding frames. A fully hidden/off-screen video gets throttled by Chrome and freezes
  // causing MediaPipe to never detect faces.
  const attachVideo = useCallback((node) => {
    candidateVideoRef.current = node
    if (node && cameraStreamRef.current) {
      if (node.srcObject !== cameraStreamRef.current) {
        node.srcObject = cameraStreamRef.current
        node.muted = true
        node.play().catch(e => console.log(e))
      }
    }
  }, [])

  // Ensure stream stays attached across round transitions
  useEffect(() => {
    if (candidateVideoRef.current && cameraStreamRef.current) {
      if (candidateVideoRef.current.srcObject !== cameraStreamRef.current) {
        candidateVideoRef.current.srcObject = cameraStreamRef.current
        candidateVideoRef.current.muted = true
        candidateVideoRef.current.play().catch(e => console.log(e))
      }
    }
  }, [round])

  // Sync refs
  useEffect(() => { currentQIdxRef.current = currentQIdx }, [currentQIdx])
  useEffect(() => { questionsRef.current = questions }, [questions])
  useEffect(() => { interviewIdRef.current = interviewId }, [interviewId])
  useEffect(() => { sessionDetailRef.current = sessionDetail }, [sessionDetail])
  useEffect(() => { candidateNameRef.current = sessionDetail?.candidate_name || '' }, [sessionDetail])
  useEffect(() => { roundRef.current = round }, [round])
  useEffect(() => { languageRef.current = language }, [language])
  useEffect(() => { countdownRef.current = countdown }, [countdown])
  useEffect(() => { askedFollowUpsCountRef.current = askedFollowUpsCount }, [askedFollowUpsCount])
  useEffect(() => { chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [chatMessages])

  useEffect(() => {
    if (!linkId) return
    const MAX_WS_RETRIES = 3

    function connectWs() {
      if (!monitoringToken) return
      const base = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL
      const wsBase = base.replace(/^http/, 'ws')
      const wsUrl = `${wsBase}/ws/interview/${linkId}?token=${encodeURIComponent(monitoringToken)}`
      const ws = new WebSocket(wsUrl)

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data)
          if (data.type === 'ai_state' && roundRef.current === 'verbal') {
            // Can sync state from backend if needed
          }
        } catch (e) { }
      }

      ws.onopen = () => {
        // Reset reconnect counter on successful connection
        wsReconnectAttemptsRef.current = 0
      }

      ws.onerror = (err) => {
        console.warn('[WS] Connection error:', err)
      }

      ws.onclose = (evt) => {
        // Don't reconnect or alert if interview is in pre_checks, intro, done, submitting, waiting, or intentional close (code 1000)
        const currentRound = roundRef.current
        if (['done', 'submitting', 'waiting', 'pre_checks', 'intro', 'voice_clone_setup'].includes(currentRound) || evt.code === 1000) {
          return
        }

        const attempt = wsReconnectAttemptsRef.current
        if (attempt < MAX_WS_RETRIES) {
          wsReconnectAttemptsRef.current = attempt + 1
          Swal.fire({
            icon: 'warning',
            title: 'Connection Lost',
            text: `Reconnecting to interview server (attempt ${attempt + 1}/${MAX_WS_RETRIES})...`,
            toast: true,
            position: 'top-end',
            showConfirmButton: false,
            timer: 3000,
            background: '#161c2d',
            color: '#fff',
          })
          wsReconnectTimeoutRef.current = setTimeout(() => {
            wsRef.current = null
            connectWs()
          }, 2000)
        } else {
          // Exhausted retries — warn the candidate; HTTP fallback is already in place for save-answer
          Swal.fire({
            icon: 'warning',
            title: 'Server Unreachable',
            text: 'Real-time connection to the server could not be restored. Your answers will still be saved automatically. Continue the interview.',
            confirmButtonText: 'Continue',
            background: '#161c2d',
            color: '#fff',
            allowOutsideClick: false,
          })
        }
      }

      wsRef.current = ws
    }

    connectWs()
    return () => {
      if (wsReconnectTimeoutRef.current) clearTimeout(wsReconnectTimeoutRef.current)
      if (wsRef.current) wsRef.current.close(1000, 'component unmounted')
    }
  }, [linkId, monitoringToken])

  const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`


  //  Distinguish page REFRESH from true tab CLOSE
  // beforeunload writes a 'refreshing' flag; pagehide reads it:
  //   • Refresh: flag is present → skip beacon; pageshow clears it afterward.
  //   • True close: pageshow never fires, flag is NOT present → fire beacon.
  // Also checks a cross-tab sessionStorage flag to prevent double-submission.
  useEffect(() => {
    const REFRESH_FLAG = `_refreshing_${linkId}`
    const SUBMIT_FLAG = `submitting_pending_${linkId}`

    // Clear any stale flag from a previous cycle
    try { sessionStorage.removeItem(REFRESH_FLAG) } catch (_) { }

    // beforeunload: mark that we are about to navigate away (could be refresh or close)
    const handleBeforeUnload = () => {
      try { sessionStorage.setItem(REFRESH_FLAG, '1') } catch (_) { }
    }

    // pageshow: fires on reload or bfcache restore — clear the refresh flag
    const handlePageShow = () => {
      try { sessionStorage.removeItem(REFRESH_FLAG) } catch (_) { }
    }

    // pagehide: fires on both refresh and close
    const handleUnload = () => {
      if (!linkId) return
      const roundNow = roundRef.current

      // Skip if not in an active interview round
      if (!roundNow || roundNow === 'done' || roundNow === 'intro' || roundNow === 'pre_checks') return

      // Skip if this is a page refresh — beforeunload set the flag, pageshow hasn't cleared it yet
      try { if (sessionStorage.getItem(REFRESH_FLAG) === '1') return } catch (_) { }

      // Skip if a submission is already running (cross-tab dedup)
      try { if (sessionStorage.getItem(SUBMIT_FLAG)) return } catch (_) { }

      // Do not submit early if time is still remaining on the clock
      if (countdownRef.current > 0) return

      // True tab-close: fire the beacon
      navigator.sendBeacon(
        `${API_BASE_URL}/complete-session/${linkId}?warnings=${warningsCount}&reason=tab_closed`,
        JSON.stringify({ reason: 'candidate_exited', timestamp: new Date().toISOString() })
      )
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('pagehide', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('pagehide', handleUnload)
    }
  }, [linkId, warningsCount])

  // ── Exit Confirmation Dialog ────────────────────────────────────────────────
  const isInterviewActive = round && round !== 'done' && round !== 'intro' && round !== 'pre_checks'
  useExitConfirmation({
    active: isInterviewActive,
    onConfirmExit: async () => {
      if (linkId) {
        await candidateFetch(
          `${API_BASE_URL}/complete-session/${linkId}?warnings=${warningsCount}&reason=tab_closed`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'candidate_exited', timestamp: new Date().toISOString() }),
            keepalive: true,
          }
        )
      }
    },
    message: `Your interview is still in progress.<br/><br/>If you leave now, your session will be marked as <strong>incomplete</strong> and you may not be able to re-enter.<br/><br/>Are you sure you want to exit?`,
  })

  // ── Screenshot / Screen-capture Prevention ───────────────────────────────
  // Active while the interview is in progress. Silently swallows PrintScreen,
  // Win+Shift+S, Ctrl+P, Ctrl+Shift+S, Alt+PrintScreen. No alerts shown.
  // Also applies @media print guard so print-to-PDF capture shows a blank page.
  useEffect(() => {
    const interviewActive = round && round !== 'pre_checks' && round !== 'done'
    if (!interviewActive) return

    const BLOCKED_KEYS = new Set(['PrintScreen', 'Snapshot'])

    const handleKeyDown = (e) => {
      const key = e.key
      const ctrl = e.ctrlKey || e.metaKey
      const shift = e.shiftKey
      const alt = e.altKey

      if (BLOCKED_KEYS.has(key)) { e.preventDefault(); e.stopImmediatePropagation(); return }
      if ((e.metaKey || key === 'Meta') && shift && key === 'S') { e.preventDefault(); e.stopImmediatePropagation(); return }
      if (ctrl && shift && key === 'S') { e.preventDefault(); e.stopImmediatePropagation(); return }
      if (ctrl && (key === 'p' || key === 'P')) { e.preventDefault(); e.stopImmediatePropagation(); return }
      if (ctrl && shift && (key === 'p' || key === 'P')) { e.preventDefault(); e.stopImmediatePropagation(); return }
      if (alt && BLOCKED_KEYS.has(key)) { e.preventDefault(); e.stopImmediatePropagation(); return }
    }

    const handleKeyUp = (e) => {
      if (BLOCKED_KEYS.has(e.key)) { e.preventDefault(); e.stopImmediatePropagation() }
    }

    const handleKeyPress = (e) => {
      if (BLOCKED_KEYS.has(e.key)) {
        e.preventDefault(); e.stopImmediatePropagation()
        try { navigator.clipboard.writeText('') } catch (_) { /* no-op */ }
      }
    }

    const styleEl = document.createElement('style')
    styleEl.id = 'voice-interview-screenshot-guard'
    styleEl.textContent = `
      @media print {
        body * { visibility: hidden !important; }
        body::after {
          content: '' !important;
          visibility: visible !important;
          display: block !important;
          background: #000 !important;
          position: fixed !important;
          inset: 0 !important;
        }
      }
    `
    document.head.appendChild(styleEl)

    document.addEventListener('keydown', handleKeyDown, true)
    document.addEventListener('keyup', handleKeyUp, true)
    document.addEventListener('keypress', handleKeyPress, true)

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('keyup', handleKeyUp, true)
      document.removeEventListener('keypress', handleKeyPress, true)
      document.getElementById('voice-interview-screenshot-guard')?.remove()
    }
  }, [round])
  // ─────────────────────────────────────────────────────────────────────────


  //  Persist round, answeredCount, and startedAt to sessionStorage ─────
  // On every round change: write the new round so refresh can restore it.
  // 'startedAt' is written once when verbal begins (to anchor the countdown).
  // We deliberately do NOT persist 'submitting' or 'done' — those are server-side truths.
  useEffect(() => {
    if (!_sessionKey) return
    const existing = (() => { try { return JSON.parse(sessionStorage.getItem(_sessionKey) || '{}') } catch { return {} } })()
    if (round === 'verbal' && !existing.startedAt) {
      sessionStorage.setItem(_sessionKey, JSON.stringify({ ...existing, startedAt: Date.now(), round }))
    } else if (round === 'verbal' || round === 'waiting') {
      // Keep round persisted for active interview rounds only
      sessionStorage.setItem(_sessionKey, JSON.stringify({ ...existing, round }))
    }
  }, [round, _sessionKey])

  useEffect(() => {
    if (!_sessionKey) return
    const existing = (() => { try { return JSON.parse(sessionStorage.getItem(_sessionKey) || '{}') } catch { return {} } })()
    sessionStorage.setItem(_sessionKey, JSON.stringify({ ...existing, currentQIdx }))
  }, [currentQIdx, _sessionKey])

  useEffect(() => {
    if (!_sessionKey) return
    const existing = (() => { try { return JSON.parse(sessionStorage.getItem(_sessionKey) || '{}') } catch { return {} } })()
    sessionStorage.setItem(_sessionKey, JSON.stringify({ ...existing, answeredCount }))
  }, [answeredCount, _sessionKey])

  useEffect(() => {
    if (!_sessionKey) return
    const existing = (() => { try { return JSON.parse(sessionStorage.getItem(_sessionKey) || '{}') } catch { return {} } })()
    sessionStorage.setItem(_sessionKey, JSON.stringify({ ...existing, askedFollowUpsCount }))
  }, [askedFollowUpsCount, _sessionKey])

  useEffect(() => {
    if (!linkId) { setError('Missing session ID.'); setLoading(false); return }
    //  Loading safeguard ────────────────────────────────────────────
    let hasTimedOut = false
    const loadingTimeout = setTimeout(() => {
      hasTimedOut = true
      setError('Unable to reach the interview server. Please check your connection and refresh the page.')
      setLoading(false)
    }, 20000)
    async function init() {
      try {
        const r = await fetch(`${API_BASE_URL}/session/${linkId}`)
        if (hasTimedOut) return
        const d = unwrapInterviewPayload(await r.json())
        if (hasTimedOut) return
        if (!r.ok || d.status !== 'success') throw new Error(d.detail || 'Session not found.')
        if (d.is_deactivated) throw new Error('This link is deactivated.')
        if (d.is_expired) throw new Error('This link has expired.')
        if (d.session_status === 'completed') throw new Error('Interview already completed.')

        // ── Drain any complete-session that failed on the previous load ────────
        // If /complete-session failed (network/server crash), we stored a retry key.
        try {
          const pendingKey = `complete_session_pending_${linkId}`
          if (sessionStorage.getItem(pendingKey) === '1') {
            candidateFetch(`${API_BASE_URL}/complete-session/${linkId}`, { method: 'POST' })
              .then(res => { if (res.ok) sessionStorage.removeItem(pendingKey) })
              .catch(() => { })
          }
        } catch (_) { }
        setSessionDetail(d)
        const langVal = d.language || 'English'
        setLanguage(langVal.charAt(0).toUpperCase() + langVal.slice(1).toLowerCase())
        setInterviewType(d.interview_type || 'Technical')
        // Read voice_clone flag set by admin when creating the session
        voiceCloningEnabledRef.current = !!(d.voice_clone)
        if (d.custom_voice_id) {
          voiceCloneIdRef.current = d.custom_voice_id;
        }

        // Calculate duration based on rounds
        const typeStr = d.interview_type || 'Technical'
        let numRounds = 1;
        if (typeStr.includes('Coding') && typeStr.includes('Case Study')) numRounds = 3;
        else if (typeStr === 'Technical' || typeStr === 'Non-Technical' || typeStr.includes('Coding') || typeStr.includes('Case Study')) numRounds = 2;

        const durationPerRound = Math.floor((d.interview_duration || 30) * 60 / numRounds);
        setRoundDuration(durationPerRound);
        if (_savedSession?.startedAt) {
          const elapsed = Math.floor((Date.now() - _savedSession.startedAt) / 1000);
          setCountdown(Math.max(0, durationPerRound - elapsed));
        } else {
          setCountdown(durationPerRound);
        }

        const fd = new FormData(); fd.append('link_id', linkId)
        const sr = await fetch(`${API_BASE_URL}/start-session-interview`, { method: 'POST', body: fd })
        if (hasTimedOut) return
        const sd = unwrapInterviewPayload(await sr.json())
        if (hasTimedOut) return
        if (!sr.ok) throw new Error(sd.detail || 'Failed to start session.')
        if (sd.is_expired) throw new Error(sd.message || 'This interview link has expired.')
        if (sd.is_before_schedule) {
          const scheduled = sd.scheduled_start ? new Date(sd.scheduled_start).toLocaleString() : 'the scheduled time'
          throw new Error(`This interview is not available yet. It starts at ${scheduled}.`)
        }
        if (sd.session_status === 'completed') throw new Error('Interview already completed.')

        const qs = normalizeInterviewQuestions(sd)
          .filter(q => q.type !== 'coding' && q.type !== 'case_study') // verbal only
          .slice(0, 22)

        if (!qs.length) throw new Error('No questions found for this session.')
        setQuestions(qs)
        if (_savedSession?.currentQIdx == null) {
          const resumeQuestionId = Number(sd.resume_question_id || sd.first_question?.id || 1)
          const resumeIndex = qs.findIndex(question => Number(question.id) === resumeQuestionId)
          setCurrentQIdx(resumeIndex >= 0 ? resumeIndex : 0)
        }
        setInterviewId(sd.interview_id || '')
        const candidateToken = sd.monitoring_token || ''
        setMonitoringToken(candidateToken)
        setCandidateSessionAuth(candidateToken, linkId, sd.interview_id || '')
        setLoading(false)
        clearTimeout(loadingTimeout)
      } catch (e) {
        if (!hasTimedOut) setError(e.message)
        setLoading(false)
        clearTimeout(loadingTimeout)
      }
    }
    init()
    return () => clearTimeout(loadingTimeout)
  }, [linkId])

  // ── TTS with female voice ──────────────────────────────────────────────────
  const stopAudio = useCallback(() => {
    isTTSPlayingRef.current = false
    if (activeAudioRef.current) {
      activeAudioRef.current.onended = null
      activeAudioRef.current.onerror = null
      activeAudioRef.current.pause()
      activeAudioRef.current.src = ''
      activeAudioRef.current = null
    }
    if (currentAudioRef.current) {
      currentAudioRef.current.onended = null
      currentAudioRef.current.onerror = null
      currentAudioRef.current.pause()
      currentAudioRef.current.src = ''
      currentAudioRef.current = null
    }
  }, [])
  const speak = useCallback(async (text, onEnd) => {
    stopAudio()  // cancel any previous audio first
    isTTSPlayingRef.current = true
    try {
      setAiStatus('speaking')
      const res = await candidateFetch(`${API_BASE_URL}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voice: 'shimmer',
          language: languageRef.current,
          use_custom_voice: voiceCloningEnabledRef.current,
          // voice_id from CARTESIA_VOICE_ID env var is used server-side by default
          // Per-session override only if explicitly set (e.g. future cloning flow)
          ...(voiceCloneIdRef.current ? { voice_id: voiceCloneIdRef.current } : {})
        })
      })
      if (!res.ok) throw new Error('TTS Failed')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      activeAudioRef.current = audio
      audio.onended = () => {
        setTimeout(() => {
          isTTSPlayingRef.current = false
          currentAudioRef.current = null
          if (activeAudioRef.current === audio) {
            setAiStatus('listening')
            activeAudioRef.current = null
          }
          URL.revokeObjectURL(url)
          onEnd?.()
        }, 400) // 400ms echo-dissipation tail
      }
      audio.onerror = () => {
        setTimeout(() => {
          isTTSPlayingRef.current = false
          currentAudioRef.current = null
          if (activeAudioRef.current === audio) {
            setAiStatus('idle')
            activeAudioRef.current = null
          }
          onEnd?.()
        }, 100)
      }
      audio.play().catch(() => {
        isTTSPlayingRef.current = false
        currentAudioRef.current = null
        setAiStatus('idle')
        onEnd?.()
      })
    } catch (e) {
      console.warn("Backend TTS unavailable, falling back to browser speech synthesis:", e)
      if (window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel()
          const utterance = new SpeechSynthesisUtterance(text)
          const bcp47Map = {
            'Hindi': 'hi-IN', 'Telugu': 'te-IN', 'Tamil': 'ta-IN',
            'Malayalam': 'ml-IN', 'Kannada': 'kn-IN', 'English': 'en-IN'
          }
          const targetLang = bcp47Map[languageRef.current] || 'en-IN'
          utterance.lang = targetLang
          const prefix = targetLang.split('-')[0]
          const voices = window.speechSynthesis.getVoices()
          const preferred = voices.find(v => v.lang.startsWith(prefix) && (v.name.includes("Female") || v.name.includes("Google")))
          if (preferred) utterance.voice = preferred
          
          utterance.onend = () => {
            isTTSPlayingRef.current = false
            setAiStatus('listening')
            onEnd?.()
          }
          utterance.onerror = () => {
            isTTSPlayingRef.current = false
            setAiStatus('idle')
            onEnd?.()
          }
          setAiStatus('speaking')
          window.speechSynthesis.speak(utterance)
          return
        } catch (synthErr) {
          console.error("Browser speech synthesis failed:", synthErr)
        }
      }
      isTTSPlayingRef.current = false
      setAiStatus('idle')
      onEnd?.()
    }
  }, [stopAudio])

  const addMsg = useCallback((role, text) => setChatMessages(p => [...p, { role, text }]), [])
  const aiSay = useCallback((text, onEnd) => {
    if (isTransitioningRef.current || roundRef.current === 'done') return;
    addMsg('ai', text); speak(text, onEnd)
  }, [addMsg, speak])

  // ── Typewriter helper ─────────────────────────────────────────────────────
  const typewrite = useCallback((text, onDone) => {
    clearTimeout(typewriterRef.current)
    setDisplayedQuestion('')
    setIsTyping(true)
    let i = 0
    const step = () => {
      i++
      setDisplayedQuestion(text.slice(0, i))
      if (i < text.length) {
        typewriterRef.current = setTimeout(step, 22)
      } else {
        setIsTyping(false)
        onDone?.()
      }
    }
    typewriterRef.current = setTimeout(step, 30)
  }, [])

  // Update typewriter whenever question changes
  useEffect(() => {
    const q = questions[currentQIdx]
    if (q?.text) typewrite(q.text)
  }, [currentQIdx, questions])

  // ── Screen & Camera Recording ───────────────────────────────────────────────
  const createVideoRecorder = useCallback((stream, preferredTypes = []) => {
    const mimeType = preferredTypes.find(type => {
      try { return MediaRecorder.isTypeSupported(type) } catch (_) { return false }
    })
    return new MediaRecorder(stream, {
      ...RECORDING_OPTIONS,
      ...(mimeType ? { mimeType } : {}),
    })
  }, [])

  const startVoiceRecorder = useCallback(({ stream, preferredTypes, chunksRef, bytesRef, truncatedRef, recorderRef, mimeTypeRef, reset = true }) => {
    if (reset) {
      chunksRef.current = []
      bytesRef.current = 0
      truncatedRef.current = false
    } else if (truncatedRef.current) {
      return
    }
    if (recorderRef.current?.state === 'recording') {
      try { recorderRef.current.stop() } catch (_) { }
    }
    const mr = createVideoRecorder(stream, preferredTypes)
    if (mimeTypeRef && (reset || !mimeTypeRef.current)) {
      mimeTypeRef.current = mr.mimeType || 'video/webm'
    }
    mr.ondataavailable = e => {
      if (e.data.size <= 0) return
      if (bytesRef.current + e.data.size > MAX_RECORDING_BYTES_PER_STREAM) {
        truncatedRef.current = true
        if (mr.state === 'recording') mr.stop()
        return
      }
      bytesRef.current += e.data.size
      chunksRef.current.push(e.data)
    }
    mr.onerror = e => console.error('[VoiceRec] Recorder error:', e)
    mr.start(5000)
    recorderRef.current = mr
  }, [createVideoRecorder])

  // Keep camera video alive throughout the interview; if OS/driver/device temporarily
  // ends the video track, re-acquire it into a new MediaStream so preview, proctoring,
  // MediaRecorder, and LiveKit syncTracks() recover automatically without flickering off.
  const attachVoiceCameraRecovery = useCallback((camStream) => {
    if (!camStream) return
    const bindTrack = (targetStream) => {
      targetStream.getVideoTracks().forEach(track => {
        if (track._voiceRecoveryAttached || track.readyState === 'ended') return
        track._voiceRecoveryAttached = true
        track.onended = async () => {
          if (
            isInterviewOverRef.current ||
            submittingRef.current ||
            roundRef.current === 'submitting' ||
            roundRef.current === 'done'
          ) {
            return
          }
          if (cameraStreamRef.current !== targetStream || cameraRecoveringRef.current) return
          cameraRecoveringRef.current = true
          try {
            const liveAudioTracks = (targetStream.getAudioTracks() || []).filter(t => t.readyState === 'live')
            const needAudio = liveAudioTracks.length === 0
            let freshCam = null
            try {
              freshCam = await navigator.mediaDevices.getUserMedia({
                video: { width: { ideal: 960, max: 960 }, height: { ideal: 540, max: 540 }, frameRate: { ideal: 15, max: 15 } },
                audio: needAudio,
              })
            } catch (_) {
              freshCam = await navigator.mediaDevices.getUserMedia({ video: true, audio: needAudio })
            }

            if (
              isInterviewOverRef.current ||
              submittingRef.current ||
              roundRef.current === 'submitting' ||
              roundRef.current === 'done'
            ) {
              freshCam.getTracks().forEach(t => t.stop())
              return
            }

            const preservedAudio = liveAudioTracks.length > 0 ? liveAudioTracks : freshCam.getAudioTracks()
            const rebuiltStream = new MediaStream([...freshCam.getVideoTracks(), ...preservedAudio])
            targetStream.getVideoTracks().forEach(t => {
              t.onended = null
              if (t.readyState === 'live') t.stop()
            })
            cameraStreamRef.current = rebuiltStream

            if (candidateVideoRef.current) {
              candidateVideoRef.current.srcObject = rebuiltStream
              candidateVideoRef.current.muted = true
              candidateVideoRef.current.play().catch(() => { })
            }

            const shouldRecord = sessionDetailRef.current?.record_video !== false
            const isInterviewActive = !['pre_checks', 'intro', 'submitting', 'done'].includes(roundRef.current)
            if (shouldRecord && isInterviewActive && (!cameraRecorderRef.current || cameraRecorderRef.current.state === 'inactive')) {
              startVoiceRecorder({
                stream: rebuiltStream,
                preferredTypes: ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'],
                chunksRef: cameraChunksRef,
                bytesRef: cameraBytesRef,
                truncatedRef: cameraRecordingTruncatedRef,
                recorderRef: cameraRecorderRef,
                mimeTypeRef: cameraMimeTypeRef,
                reset: false,
              })
            }

            bindTrack(rebuiltStream)
            console.log('[VoiceInterview] Recovered ended camera track and refreshed MediaStream')
          } catch (err) {
            console.warn('[VoiceInterview] Camera recovery failed:', err?.message || err)
          } finally {
            cameraRecoveringRef.current = false
          }
        }
      })
    }
    bindTrack(camStream)
  }, [startVoiceRecorder])

  const acquireAndAttachScreenStream = useCallback(async ({ resetRecording = true } = {}) => {
    const shouldRecord = sessionDetailRef.current?.record_video !== false
    let screenStream = null
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor', frameRate: { ideal: 10, max: 15 }, width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 } },
        audio: true
      })
    } catch (_) {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false
      })
    }

    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => { })
    }

    const videoTrack = screenStream?.getVideoTracks()?.[0]
    if (!videoTrack) {
      screenStream?.getTracks().forEach(t => t.stop())
      throw new Error("Screen sharing is required to proceed.")
    }

    const settings = videoTrack.getSettings ? videoTrack.getSettings() : {}
    if (settings.displaySurface && settings.displaySurface !== 'monitor') {
      screenStream.getTracks().forEach(t => t.stop())
      throw new Error("Please select 'Entire Screen' when sharing. Window or Tab sharing is not allowed.")
    }

    // Clear listeners and stop any superseded raw screen share stream before swapping
    if (rawScreenStreamRef.current && rawScreenStreamRef.current !== screenStream) {
      rawScreenStreamRef.current.getTracks().forEach(t => {
        t.onended = null
        t.stop()
      })
    }
    rawScreenStreamRef.current = screenStream

    videoTrack.onended = () => {
      if (
        isInterviewOverRef.current ||
        submittingRef.current ||
        roundRef.current === 'submitting' ||
        roundRef.current === 'done' ||
        rawScreenStreamRef.current !== screenStream
      ) {
        return
      }
      screenShareViolationHandlerRef.current?.()
    }

    const micStream = cameraStreamRef.current
    if (screenAudioCtxRef.current) {
      screenAudioCtxRef.current.close().catch(() => { })
      screenAudioCtxRef.current = null
    }

    let finalScreenStream = screenStream
    if (micStream && (micStream.getAudioTracks().length > 0 || screenStream.getAudioTracks().length > 0)) {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext
        const ctx = new AudioCtx()
        screenAudioCtxRef.current = ctx
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => { })
        }
        const dest = ctx.createMediaStreamDestination()
        micStream.getAudioTracks().filter(t => t.readyState === 'live').forEach(t => {
          const src = ctx.createMediaStreamSource(new MediaStream([t]))
          src.connect(dest)
        })
        screenStream.getAudioTracks().filter(t => t.readyState === 'live').forEach(t => {
          const src = ctx.createMediaStreamSource(new MediaStream([t]))
          src.connect(dest)
        })
        finalScreenStream = new MediaStream([...screenStream.getVideoTracks(), ...dest.stream.getAudioTracks()])
      } catch (audioMixErr) {
        console.warn('[VoiceInterview] Audio mixing fallback to screenStream:', audioMixErr?.message || audioMixErr)
        finalScreenStream = screenStream
      }
    }

    mediaStreamRef.current = finalScreenStream

    if (shouldRecord) {
      startVoiceRecorder({
        stream: finalScreenStream,
        preferredTypes: [
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp8',
          'video/webm',
          'video/mp4',
        ],
        chunksRef: recordedChunksRef,
        bytesRef: recordedBytesRef,
        truncatedRef: screenRecordingTruncatedRef,
        recorderRef: mediaRecorderRef,
        mimeTypeRef: screenMimeTypeRef,
        reset: resetRecording,
      })
    }

    return finalScreenStream
  }, [startVoiceRecorder])

  const restartVoiceScreenShare = useCallback(async () => {
    try {
      await acquireAndAttachScreenStream({ resetRecording: false })
      setIsRecording(true)
      return { ok: true }
    } catch (err) {
      return {
        ok: false,
        error: err?.message || "Please select 'Entire Screen' to continue your interview."
      }
    }
  }, [acquireAndAttachScreenStream])

  const startScreenRecording = useCallback(async () => {
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen().catch(() => { })
      }

      const shouldRecord = sessionDetailRef.current?.record_video !== false

      // 1. Get Camera & Mic Stream first so audio mixing can attach cleanly when screen share starts
      let micStream = cameraStreamRef.current
      try {
        if (!micStream || micStream.getTracks().some(t => t.readyState === 'ended')) {
          try {
            micStream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 960, max: 960 }, height: { ideal: 540, max: 540 }, frameRate: { ideal: 15, max: 15 } },
              audio: true,
            })
          } catch (_) {
            micStream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: true,
            })
          }
          cameraStreamRef.current = micStream
        }
        attachVoiceCameraRecovery(micStream)

        if (shouldRecord) {
          startVoiceRecorder({
            stream: micStream,
            preferredTypes: ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'],
            chunksRef: cameraChunksRef,
            bytesRef: cameraBytesRef,
            truncatedRef: cameraRecordingTruncatedRef,
            recorderRef: cameraRecorderRef,
            mimeTypeRef: cameraMimeTypeRef,
            reset: true,
          })
        }

        // Attach for Proctoring
        if (candidateVideoRef.current) {
          candidateVideoRef.current.srcObject = micStream;
          candidateVideoRef.current.muted = true;
          candidateVideoRef.current.play().catch(e => console.log(e));
        }
      } catch (err) {
        console.warn("Could not get camera/mic stream for recording:", err)
      }

      // 2. Get Screen Stream, enforce Entire Screen, mix audio, and start Screen Recorder
      await acquireAndAttachScreenStream({ resetRecording: true })

      setIsRecording(true)
      return true
    } catch (e) {
      console.warn('Screen/Camera setup failed or denied:', e)
      await Swal.fire({
        title: sessionDetailRef.current?.record_video !== false ? 'Screen Sharing Required' : 'Permissions Required',
        text: e?.message || 'Please grant the required permissions to start this proctored interview.',
        icon: 'warning',
        background: '#161c2d',
        color: '#fff',
      })
      return false
    }
  }, [acquireAndAttachScreenStream, attachVoiceCameraRecovery, startVoiceRecorder])

  const stopAndUploadRecording = useCallback(async (iid) => {
    const screenMr = mediaRecorderRef.current
    const cameraMr = cameraRecorderRef.current

    setIsRecording(false)

    const stopRecorderAndFlush = recorder => new Promise(resolve => {
      if (!recorder || recorder.state === 'inactive') {
        resolve()
        return
      }
      const timeout = setTimeout(resolve, 4000)
      recorder.onstop = () => {
        clearTimeout(timeout)
        resolve()
      }
      try { recorder.requestData() } catch (_) { }
      try { recorder.stop() } catch (_) {
        clearTimeout(timeout)
        resolve()
      }
    })

    await Promise.all([
      stopRecorderAndFlush(screenMr),
      stopRecorderAndFlush(cameraMr),
    ])
    rawScreenStreamRef.current?.getTracks().forEach(t => {
      t.onended = null
      t.stop()
    })
    rawScreenStreamRef.current = null
    if (screenAudioCtxRef.current) {
      screenAudioCtxRef.current.close().catch(() => { })
      screenAudioCtxRef.current = null
    }
    mediaStreamRef.current?.getTracks().forEach(t => t.stop())
    cameraStreamRef.current?.getTracks().forEach(t => {
      t.onended = null
      t.stop()
    })

    const uploadRecording = async (chunksRef, bytesRef, type, truncated, recordedMime, progressOffset = 0, progressWeight = 50) => {
      if (!chunksRef.current.length) {
        console.log(`[VoiceRec] No chunks for ${type}, skipping upload.`)
        setUploadProgress(prev => Math.max(prev, progressOffset + progressWeight))
        return
      }
      const cleanMime = (recordedMime || 'video/webm').split(';')[0].trim() || 'video/webm'
      const ext = cleanMime.includes('mp4') ? 'mp4' : 'webm'
      const blob = new Blob(chunksRef.current, { type: cleanMime })
      if (blob.size < 1000) {
        console.warn(`[VoiceRec] ${type} blob too small (${blob.size} bytes), skipping upload.`)
        setUploadProgress(prev => Math.max(prev, progressOffset + progressWeight))
        return
      }

      console.log(`[VoiceRec] Uploading ${type} | interview_id=${iid} link_id=${linkId} size=${blob.size} mime=${cleanMime}`)

      let lastError
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await new Promise((resolve, reject) => {
            setUploadStatusText(`Securing ${type === 'camera' ? 'camera' : 'screen'} recording (attempt ${attempt + 1}/3)...`)
            const fd = new FormData()
            fd.append('interview_id', iid)
            fd.append('link_id', linkId || '')
            fd.append('recording_type', type)
            fd.append('recording_upload_id', `${recordingUploadSessionId}-${type}`)
            fd.append('recording_truncated', String(truncated))
            fd.append('file', blob, `${type}_recording.${ext}`)

            const xhr = new XMLHttpRequest()
            const uploadBase = (API_BASE_URL || '').replace(/\/+$/, '')
            const uploadUrl = `${uploadBase}/upload-full-recording`
            xhr.open('POST', uploadUrl, true)
            xhr.timeout = 5 * 60 * 1000

            const token = getCandidateSessionToken()
            if (token) {
              xhr.setRequestHeader('Authorization', `Bearer ${token}`)
            }

            xhr.upload.onprogress = (e) => {
              if (e.lengthComputable && e.total > 0) {
                const fraction = e.loaded / e.total
                const totalPct = Math.round(progressOffset + fraction * progressWeight)
                setUploadProgress(Math.min(95, Math.max(5, totalPct)))
              }
            }

            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                let respJson = {}
                try { respJson = JSON.parse(xhr.responseText || '{}') } catch (_) { }
                console.log(`[VoiceRec] ${type} upload success | interview_id=${iid} storage=${respJson.storage || 'unknown'}`)
                chunksRef.current = []
                bytesRef.current = 0
                setUploadProgress(prev => Math.max(prev, progressOffset + progressWeight))
                resolve()
              } else {
                reject(new Error(`HTTP ${xhr.status}: ${xhr.responseText || ''}`))
              }
            }

            xhr.onerror = () => reject(new Error(`Network error during ${type} recording upload`))
            xhr.ontimeout = () => reject(new Error(`Upload timeout for ${type} recording`))
            xhr.send(fd)
          })
          return
        } catch (error) {
          lastError = error
          console.warn(`[VoiceRec] ${type} upload attempt ${attempt + 1}/3 failed | interview_id=${iid} error=${error?.message || error}`)
          if (attempt < 2) {
            await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1)))
          }
        }
      }
      throw lastError
    }

    const failures = []
    try {
      setUploadStatusText("Securing camera recording...")
      await uploadRecording(
        cameraChunksRef,
        cameraBytesRef,
        'camera',
        cameraRecordingTruncatedRef.current,
        cameraMimeTypeRef.current,
        5,
        45,
      )
    } catch (camErr) {
      console.error('[VoiceRec] Camera recording upload failed after retries:', camErr)
      failures.push({ type: 'camera', error: camErr?.message || String(camErr) })
    }

    try {
      setUploadStatusText("Securing screen recording...")
      await uploadRecording(
        recordedChunksRef,
        recordedBytesRef,
        'screen',
        screenRecordingTruncatedRef.current,
        screenMimeTypeRef.current,
        50,
        45,
      )
    } catch (scrErr) {
      console.error('[VoiceRec] Screen recording upload failed after retries:', scrErr)
      failures.push({ type: 'screen', error: scrErr?.message || String(scrErr) })
    }

    if (failures.length > 0) {
      for (const f of failures) {
        await candidateFetch(`${API_BASE_URL}/recording-upload-failure`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            interview_id: iid,
            link_id: linkId,
            recording_type: f.type,
            error: String(f.error || 'Upload failed').slice(0, 500),
          }),
        }).catch(() => { })
      }
      throw new Error(failures.map(f => `${f.type}: ${f.error}`).join('; '))
    }
  }, [linkId, recordingUploadSessionId])

  // ── Hybrid STT (Web Speech API captions + Continuous Whisper STT) ───────────
  const interimTextRef = useRef('')
  const whisperTxRef = useRef('')
  const whisperRecorderRef = useRef(null)
  const whisperChunksRef = useRef([])
  const whisperFlushTimerRef = useRef(null)
  const webSpeechWatchdogRef = useRef(null)

  // ── STT Concurrency, Queue & Sequence Control ─────────────────────────────
  const sttInFlightRef = useRef(false)
  const queuedChunkRef = useRef(null)
  const sttSeqRef = useRef(0)
  const lastProcessedSeqRef = useRef(0)
  const whisperStopPromiseRef = useRef(Promise.resolve())
  const resolveWhisperStopRef = useRef(null)
  const lastSttHadAudioRef = useRef(false)
  const lastSttFailedRef = useRef(false)
  // Monotonic counter — bumps every time a fresh Whisper MediaRecorder is created.
  // Used to suppress stale `onstop` callbacks that would otherwise restart STT twice.
  const whisperRecorderGenerationRef = useRef(0)
  // Tracks the peak RMS seen during the current Whisper chunk so we can skip
  // the /stt request entirely when the chunk is silent.
  // Calibrated to 0.015 to match VAD_SPEECH_THRESHOLD and useInterviewMedia.js (0.012),
  // preventing false silence drops on normal conversational voice while blocking zero-audio background hum.
  const chunkPeakRmsRef = useRef(0)
  const CHUNK_SEND_RMS_THRESHOLD = 0.015

  // ── Merge consecutive Whisper chunks (12-second slices) ──
  // Whisper receives one ~12s audio slice every flush. The slices overlap at
  // the boundary, so we detect the overlap and append only the new tail.
  // Pure append with no overlap detection causes text to double up; pure
  // replace (the old behavior) causes text to vanish. This helper sits in
  // between and is robust to partial overlap.
  const mergeWhisperChunks = (previous, fresh) => {
    const prev = (previous || '').trim()
    const next = (fresh || '').trim()
    if (!prev) return next
    if (!next) return prev

    // 1. The new chunk fully contains the previous one (rare but possible when
    // the previous chunk was a fragment)
    if (next.toLowerCase().includes(prev.toLowerCase())) {
      return next
    }

    // 2. Find the longest word-suffix of `prev` that matches a word-prefix of
    //    `next`. We slide a window from min(prev, next) word count down to 1.
    const prevWords = prev.split(/\s+/)
    const nextWords = next.split(/\s+/)
    const maxOverlap = Math.min(prevWords.length, nextWords.length, 25)

    for (let len = maxOverlap; len > 0; len--) {
      const suffix = prevWords.slice(-len).join(' ').toLowerCase()
      const prefix = nextWords.slice(0, len).join(' ').toLowerCase()
      if (suffix === prefix) {
        const newTail = nextWords.slice(len).join(' ')
        if (!newTail) return prev
        return prev + ' ' + newTail
      }
    }

    // 3. Fuzzy fallback — tolerate 1–2 word mismatches in the overlap window
    //    (Whisper sometimes rephrases a single word across the boundary).
    for (let len = maxOverlap; len >= 3; len--) {
      const suffixWords = prevWords.slice(-len)
      const prefixWords = nextWords.slice(0, len)
      let matches = 0
      for (let i = 0; i < len; i++) {
        if (suffixWords[i].toLowerCase() === prefixWords[i].toLowerCase()) matches++
      }
      // 80% of words must match for us to call it an overlap
      if (matches >= Math.max(2, Math.floor(len * 0.8))) {
        const overlapLen = matches
        const newTail = nextWords.slice(overlapLen).join(' ')
        if (!newTail) return prev
        return prev + ' ' + newTail
      }
    }

    // 4. No overlap detected — fall back to plain append with a space
    return prev + ' ' + next
  }

  // Send /stt request with HTTP 429 exponential backoff retry
  const sendSttRequestWithRetry = useCallback(async (seq, validAudioBlob, langCode, retriesLeft = 1, backoffMs = 800) => {
    if (isTTSPlayingRef.current) return '' // Hard gate: ignore audio chunks captured while TTS is reading a question
    const fd = new FormData()
    const extension = validAudioBlob.type.includes('ogg')
      ? 'ogg'
      : validAudioBlob.type.includes('mp4')
        ? 'mp4'
        : 'webm'
    fd.append('file', validAudioBlob, `utterance_${seq}.${extension}`)
    if (sessionDetailRef.current?.candidate_name) {
      fd.append('candidate_name', sessionDetailRef.current.candidate_name)
    }
    fd.append('language', languageRef.current || 'English')
    const webSpeechFallback = (accumulatedTranscriptRef.current || interimTextRef.current || '').trim()
    if (webSpeechFallback) {
      fd.append('fallback_text', webSpeechFallback)
    }

    // Append known_terms (skills, role, company name) to steer Whisper vocabulary
    const rawTerms = [
      sessionDetailRef.current?.company_name,
      sessionDetailRef.current?.company,
      sessionDetailRef.current?.role,
      sessionDetailRef.current?.job_role,
      sessionDetailRef.current?.interview_title,
      ...(Array.isArray(sessionDetailRef.current?.skills) ? sessionDetailRef.current.skills : (sessionDetailRef.current?.skills ? sessionDetailRef.current.skills.split(',') : [])),
      ...(Array.isArray(sessionDetailRef.current?.known_terms) ? sessionDetailRef.current.known_terms : [])
    ].filter(Boolean).map(s => String(s).trim()).filter(s => s.length > 1)
    const cleanKnownTerms = Array.from(new Set(rawTerms)).join(', ')
    if (cleanKnownTerms) {
      fd.append('known_terms', cleanKnownTerms)
    }

    const t0 = performance.now()

    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 25000)
      let res
      try {
        res = await candidateFetch(
          `${API_BASE_URL}/stt?language=${langCode}`,
          { method: 'POST', body: fd, signal: controller.signal },
        )
      } finally {
        clearTimeout(timeoutId)
      }
      const dt = Math.round(performance.now() - t0)

      if (res.status === 429 && retriesLeft > 0) {
        const jitter = Math.floor(Math.random() * 400)
        const delay = backoffMs + jitter
        console.warn(`🚨 [STT CONCURRENCY] HTTP 429 Rate Limit Exceeded for Seq #${seq}. Retrying in ${delay}ms... (${retriesLeft} retries left)`)
        await new Promise(r => setTimeout(r, delay))
        return sendSttRequestWithRetry(seq, validAudioBlob, langCode, retriesLeft - 1, backoffMs * 2)
      }

      if (res.ok) {
        const data = await res.json()
        console.debug(`STT request #${seq} completed in ${dt}ms`)

        // Sequence ID check: Ignore out-of-order Whisper responses
        if (seq < lastProcessedSeqRef.current) {
          console.warn(`⚠️ [STT CONCURRENCY] Discarded out-of-order Seq #${seq} (Current Last Processed: #${lastProcessedSeqRef.current})`)
          return
        }
        lastProcessedSeqRef.current = seq

        if (data && data.transcript && data.transcript.trim()) {
          const freshWhisper = data.transcript.trim()

          const isHallucination = /^(transcribe verbatim\.?|thank you(?:\s+for\s+(?:watching|listening))?\.?|amara\.org\.?|subtitles by\s.*)$/i.test(freshWhisper)
          if (isHallucination) {
            console.debug(`[STT HALLUCINATION GATE] Ignored: "${freshWhisper}"`)
            return ''
          }

          // Each Whisper chunk is a 12-second audio slice — consecutive slices
          // OVERLAP at the boundary. We must APPEND only the new tail rather
          // than replace the whole transcript, otherwise every chunk wipes out
          // everything before it (the "stop printing" symptom).
          const previous = whisperTxRef.current.trim()
          const merged = mergeWhisperChunks(previous, freshWhisper)
          whisperTxRef.current = merged
          if (freshWhisper.trim()) {
            lastCandidateActiveTimeRef.current = Date.now()
            if (inactivityAlertCountRef.current > 0 && inactivityAlertCountRef.current < 3) {
              inactivityAlertCountRef.current = 0
              Swal.close()
            }
          }
          accumulatedTranscriptRef.current = merged
          currentTxRef.current = merged
          setTranscript(merged)
          setInterimText('')
        }
        return data?.transcript?.trim() || ''
      }
      throw new Error(`STT failed with HTTP ${res.status}`)
    } catch (err) {
      console.warn(`❌ [STT CONCURRENCY ERROR] Seq #${seq} Network/API Error:`, err)
      if (retriesLeft > 0) {
        await new Promise(resolve => setTimeout(resolve, backoffMs))
        return sendSttRequestWithRetry(
          seq,
          validAudioBlob,
          langCode,
          retriesLeft - 1,
          backoffMs * 2,
        )
      }
      throw err
    }
  }, [])

  // Process next queued STT chunk sequentially (1 in-flight request per interview)
  const processNextQueuedStt = useCallback(async () => {
    if (sttInFlightRef.current) return
    if (!queuedChunkRef.current) return

    const { seq, validAudioBlob, langCode } = queuedChunkRef.current
    queuedChunkRef.current = null // Drain queue
    sttInFlightRef.current = true

    try {
      await sendSttRequestWithRetry(seq, validAudioBlob, langCode)
    } finally {
      sttInFlightRef.current = false
      // If a newer chunk arrived while in-flight, process ONLY the latest queued chunk
      if (queuedChunkRef.current) {
        processNextQueuedStt()
      }
    }
  }, [sendSttRequestWithRetry])

  const enqueueSttChunk = useCallback((validAudioBlob, langCode) => {
    sttSeqRef.current += 1
    const seq = sttSeqRef.current

    // Queue ONLY the latest audio chunk
    queuedChunkRef.current = { seq, validAudioBlob, langCode }
    processNextQueuedStt()
  }, [processNextQueuedStt])

  const getFullTranscript = useCallback(() => {
    const finalTx = currentTxRef.current.trim()
    const interimTx = interimTextRef.current.trim()
    if (!interimTx) return finalTx
    if (!finalTx) return interimTx
    if (finalTx.endsWith(interimTx)) return finalTx
    return `${finalTx} ${interimTx}`.trim()
  }, [])

  // Authoritative transcript: Whisper is single source of truth, Web Speech is fallback
  const getAuthoritativeTranscript = useCallback(() => {
    const whisperVal = whisperTxRef.current.trim()
    const webSpeechVal = getFullTranscript()
    if (whisperVal && whisperVal.length >= 3) {
      return whisperVal
    }
    return webSpeechVal
  }, [getFullTranscript])

  const stopListening = useCallback(() => {
    isListeningRef.current = false
    clearTimeout(silenceTimerRef.current)
    clearInterval(whisperFlushTimerRef.current)
    whisperFlushTimerRef.current = null
    clearTimeout(webSpeechWatchdogRef.current)
    webSpeechWatchdogRef.current = null
    if (recognitionRef.current) {
      const oldRec = recognitionRef.current
      recognitionRef.current = null
      try {
        oldRec.onstart = null
        oldRec.onend = null
        oldRec.onerror = null
        oldRec.onresult = null
        oldRec.abort()
      } catch (_) { }
    }

    if (whisperRecorderRef.current && whisperRecorderRef.current.state !== 'inactive') {
      try { whisperRecorderRef.current.stop() } catch (_) { }
    }
    whisperRecorderRef.current = null

    stopAudio()   // ← kill any in-flight TTS

    // Preserve the Whisper-committed transcript — Web Speech final/interim
    // is merged into the accumulator but never replaces Whisper on the UI.
    if (currentSessionFinalRef.current.trim()) {
      const finalChunk = currentSessionFinalRef.current.trim()
      if (!accumulatedTranscriptRef.current.endsWith(finalChunk)) {
        accumulatedTranscriptRef.current = [accumulatedTranscriptRef.current, finalChunk].filter(Boolean).join(' ').trim()
      }
      currentSessionFinalRef.current = ''
    }
    if (interimTextRef.current.trim()) {
      const interimStr = interimTextRef.current.trim()
      if (!accumulatedTranscriptRef.current.endsWith(interimStr)) {
        accumulatedTranscriptRef.current = [accumulatedTranscriptRef.current, interimStr].filter(Boolean).join(' ').trim()
      }
    }
    // Whisper is the source of truth — prefer it over the accumulator
    const whisperVal = whisperTxRef.current.trim()
    const displayText = whisperVal || accumulatedTranscriptRef.current.trim()
    currentTxRef.current = displayText
    setTranscript(displayText)
    interimTextRef.current = ''
    setInterimText('')   // clear cursor indicator
    setAiStatus('idle')
  }, [stopAudio])

  const finishListening = useCallback(async () => {
    if (!isListeningRef.current) return getAuthoritativeTranscript()

    isListeningRef.current = false
    clearTimeout(silenceTimerRef.current)

    if (currentSessionFinalRef.current.trim()) {
      const finalChunk = currentSessionFinalRef.current.trim()
      if (!accumulatedTranscriptRef.current.endsWith(finalChunk)) {
        accumulatedTranscriptRef.current = [accumulatedTranscriptRef.current, finalChunk].filter(Boolean).join(' ').trim()
      }
      currentSessionFinalRef.current = ''
    }
    if (interimTextRef.current.trim()) {
      const interimStr = interimTextRef.current.trim()
      if (!accumulatedTranscriptRef.current.endsWith(interimStr)) {
        accumulatedTranscriptRef.current = [accumulatedTranscriptRef.current, interimStr].filter(Boolean).join(' ').trim()
      }
    }
    // Whisper is the source of truth — prefer it over the accumulator
    const whisperVal = whisperTxRef.current.trim()
    const displayText = whisperVal || accumulatedTranscriptRef.current.trim()
    currentTxRef.current = displayText
    setTranscript(displayText)
    interimTextRef.current = ''
    setInterimText('')

    if (recognitionRef.current) {
      const oldRec = recognitionRef.current
      recognitionRef.current = null
      try {
        oldRec.onstart = null
        oldRec.onend = null
        oldRec.onerror = null
        oldRec.onresult = null
        oldRec.abort()
      } catch (_) { }
    }

    const recorder = whisperRecorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.requestData() } catch (_) { }
      try { recorder.stop() } catch (_) { }
      await Promise.race([
        whisperStopPromiseRef.current,
        new Promise(resolve => setTimeout(resolve, 33000)),
      ])
    }

    whisperRecorderRef.current = null
    setAiStatus('idle')
    return getAuthoritativeTranscript()
  }, [getAuthoritativeTranscript])

  const startListening = useCallback(async (onFinish, preserveTranscript = false) => {
    if (isListeningRef.current && !preserveTranscript) return // Prevent duplicate STT listeners
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    clearInterval(whisperFlushTimerRef.current)
    whisperFlushTimerRef.current = null
    clearTimeout(webSpeechWatchdogRef.current)
    webSpeechWatchdogRef.current = null

    // Commit any captured session speech before cleaning up if preserving transcript
    if (preserveTranscript) {
      if (currentSessionFinalRef.current.trim()) {
        const finalChunk = currentSessionFinalRef.current.trim()
        if (!accumulatedTranscriptRef.current.endsWith(finalChunk)) {
          accumulatedTranscriptRef.current = [accumulatedTranscriptRef.current, finalChunk].filter(Boolean).join(' ').trim()
        }
        currentSessionFinalRef.current = ''
      }
      if (interimTextRef.current.trim()) {
        const interimStr = interimTextRef.current.trim()
        if (!accumulatedTranscriptRef.current.endsWith(interimStr)) {
          accumulatedTranscriptRef.current = [accumulatedTranscriptRef.current, interimStr].filter(Boolean).join(' ').trim()
        }
        interimTextRef.current = ''
      }
    }

    // Clean up previous instances first
    if (recognitionRef.current) {
      const oldRec = recognitionRef.current
      recognitionRef.current = null
      try {
        oldRec.onstart = null
        oldRec.onend = null
        oldRec.onerror = null
        oldRec.onresult = null
        oldRec.abort()
      } catch (_) { }
    }
    if (!preserveTranscript && whisperRecorderRef.current && whisperRecorderRef.current.state !== 'inactive') {
      try { whisperRecorderRef.current.stop() } catch (_) { }
      whisperRecorderRef.current = null
    }

    const rec = SR ? new SR() : null
    if (rec) {
      rec.lang = langMap[languageRef.current] || 'en-US'
      rec.continuous = true
      rec.interimResults = true
      rec.maxAlternatives = 1
      recognitionRef.current = rec
    }
    isListeningRef.current = true
    if (!preserveTranscript) {
      hasSpokenThisSessionRef.current = false
      accumulatedTranscriptRef.current = ''
      currentSessionFinalRef.current = ''
      currentTxRef.current = ''
      interimTextRef.current = ''
      whisperTxRef.current = ''
      whisperChunksRef.current = []
      sttInFlightRef.current = false
      queuedChunkRef.current = null
      sttSeqRef.current = 0
      lastProcessedSeqRef.current = 0
      lastSttHadAudioRef.current = false
      lastSttFailedRef.current = false
      setTranscript('')
      setInterimText('')
    }
    setAiStatus('listening')

    // ── Continuous 2.5s decodable audio stream recorder for Groq Whisper ──
    if (
      (!whisperRecorderRef.current || whisperRecorderRef.current.state === 'inactive') &&
      cameraStreamRef.current
    ) {
      try {
        // Get live audio tracks — fall back to a fresh mic stream if any are ended
        let liveAudioTracks = (cameraStreamRef.current.getAudioTracks() || []).filter(t => t.readyState === 'live')
        if (liveAudioTracks.length === 0) {
          console.warn('[STT] Audio tracks ended, requesting fresh mic stream for Whisper')
          const freshMic = await navigator.mediaDevices.getUserMedia({ audio: true })
          liveAudioTracks = freshMic.getAudioTracks()
          liveAudioTracks.forEach(t => cameraStreamRef.current.addTrack(t))
        }
        const audioStream = new MediaStream(liveAudioTracks)
        const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
        const mime = mimeCandidates.find(value => MediaRecorder.isTypeSupported(value)) || ''
        const mr = new MediaRecorder(audioStream, mime ? { mimeType: mime } : undefined)
        whisperRecorderGenerationRef.current += 1
        const myGeneration = whisperRecorderGenerationRef.current
        whisperRecorderRef.current = mr
        whisperChunksRef.current = []
        chunkPeakRmsRef.current = 0
        whisperStopPromiseRef.current = new Promise(resolve => {
          resolveWhisperStopRef.current = resolve
        })

        // 🎙️ Dynamic Endpointing (VAD): Wait for natural pauses before flushing audio 🎙️
        let rmsAnalyserCleanup = null
        try {
          const rmsCtx = new (window.AudioContext || window.webkitAudioContext)()
          const src = rmsCtx.createMediaStreamSource(audioStream)
          const analyser = rmsCtx.createAnalyser()
          analyser.fftSize = 1024
          src.connect(analyser)
          const buf = new Float32Array(analyser.fftSize)
          let rafId = 0

          // VAD Configuration Constants
          const VAD_SPEECH_THRESHOLD = 0.015 // Threshold for speech vs silence
          const VAD_SILENCE_MS = 1200        // Flush after 1.2s of continuous silence
          const VAD_MAX_CHUNK_MS = 14000     // Force flush at 14s to prevent giant chunks

          let chunkStartTime = Date.now()
          let lastSpeechTime = Date.now()
          let hasSpokenInChunk = false

          const tickRms = () => {
            analyser.getFloatTimeDomainData(buf)
            let sumSq = 0
            for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i]
            const rms = Math.sqrt(sumSq / buf.length)
            if (rms > chunkPeakRmsRef.current) chunkPeakRmsRef.current = rms

            // Dispatch event for visualizer
            window.dispatchEvent(new CustomEvent('candidate_audio_rms', { detail: rms }))

            const now = Date.now()
            const chunkDuration = now - chunkStartTime

            if (rms > VAD_SPEECH_THRESHOLD) {
              lastSpeechTime = now
              hasSpokenInChunk = true
              hasSpokenThisSessionRef.current = true
              lastCandidateVoiceTimeRef.current = now
              clearTimeout(silenceTimerRef.current)
              silenceTimerRef.current = setTimeout(() => {
                if (isListeningRef.current) {
                  finishListening().then(fullAns => onFinish?.(fullAns))
                }
              }, 8000)
            } else if (rms > CHUNK_SEND_RMS_THRESHOLD) {
              lastCandidateVoiceTimeRef.current = now
            }

            // Background noise detection (only when AI is not speaking and candidate hasn't spoken in >1200ms)
            const isCandidateTalking = (now - lastCandidateVoiceTimeRef.current < 1200)
            if (!isTTSPlayingRef?.current && !isCandidateTalking && rms > 0.055 && now > voiceNoiseCooldownRef.current) {
              voiceNoiseFrameCountRef.current++
            } else {
              voiceNoiseFrameCountRef.current = Math.max(0, voiceNoiseFrameCountRef.current - 1)
            }

            if (voiceNoiseFrameCountRef.current >= 18) {
              voiceNoiseCooldownRef.current = now + 8000
              voiceNoiseFrameCountRef.current = 0
              logProctoringAlert('noise_alert', 'Continuous background noise detected')
            }

            const silenceDuration = now - lastSpeechTime
            const shouldFlush =
              (hasSpokenInChunk && silenceDuration > VAD_SILENCE_MS) ||
              (chunkDuration > VAD_MAX_CHUNK_MS) ||
              (!hasSpokenInChunk && chunkDuration > 5000)

            if (shouldFlush) {
              if (whisperRecorderRef.current && whisperRecorderRef.current.state === 'recording') {
                try { whisperRecorderRef.current.stop() } catch (_) { }
              }
              return // Exit the loop, mr.onstop will spin up a new recorder
            }

            rafId = requestAnimationFrame(tickRms)
          }
          tickRms()
          rmsAnalyserCleanup = () => {
            cancelAnimationFrame(rafId)
            try { src.disconnect() } catch (_) { }
            try { analyser.disconnect() } catch (_) { }
            try { rmsCtx.close() } catch (_) { }
          }
        } catch (_) {
          // If AudioContext fails, we'll fall back to size-based heuristic
        }

        mr.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            whisperChunksRef.current.push(e.data)
          }
        }
        mr.onstop = async () => {
          if (myGeneration !== whisperRecorderGenerationRef.current) return
          if (rmsAnalyserCleanup) rmsAnalyserCleanup()
          const stillListening = isListeningRef.current
          try {
            const validAudioBlob = new Blob(whisperChunksRef.current, {
              type: mr.mimeType || mime || 'audio/webm',
            })
            whisperChunksRef.current = []
            const peak = chunkPeakRmsRef.current
            const isSilent = peak < CHUNK_SEND_RMS_THRESHOLD
            if (validAudioBlob.size > 1000 && !isSilent) {
              lastSttHadAudioRef.current = true
              sttSeqRef.current += 1
              const langCode = (langMap[languageRef.current] || 'en-US').split('-')[0]
              try {
                await sendSttRequestWithRetry(sttSeqRef.current, validAudioBlob, langCode)
              } catch (error) {
                lastSttFailedRef.current = true
                console.warn('Final server transcription failed:', error)
              }
            } else if (isSilent) {
              console.debug(`[STT SILENCE GATE] Skipped /stt request — chunk peak RMS=${peak.toFixed(4)} below threshold`)
            }
          } finally {
            if (myGeneration === whisperRecorderGenerationRef.current) {
              whisperRecorderRef.current = null
              resolveWhisperStopRef.current?.()
              resolveWhisperStopRef.current = null
              // Only restart the recording loop if we are still actively listening
              if (stillListening && isListeningRef.current) {
                startListening(onFinish, true)
              }
            }
          }
        }
        // Start recorder dynamically. The VAD logic (tickRms) will call .stop() automatically.
        mr.start()
      } catch (err) {
        console.warn('Failed to start Whisper chunk recorder:', err)
        resolveWhisperStopRef.current?.()
      }
    }

    // Grace period: if nothing heard initially, wait 15-20s before auto-submit
    if (!preserveTranscript) {
      clearTimeout(silenceTimerRef.current)
      silenceTimerRef.current = setTimeout(() => {
        if (isListeningRef.current) {
          finishListening().then(fullAns => onFinish?.(fullAns))
        }
      }, rec ? 15000 : 20000)
    }

    const mergeTranscripts = (accumulated, sessionFinal, sessionInterim) => {
      const acc = (accumulated || '').trim()
      const sFinal = (sessionFinal || '').trim()
      const sInterim = (sessionInterim || '').trim()

      let committed = acc

      if (sFinal) {
        if (!committed) {
          committed = sFinal
        } else if (sFinal.toLowerCase().startsWith(committed.toLowerCase())) {
          committed = sFinal
        } else if (committed.toLowerCase().endsWith(sFinal.toLowerCase())) {
          // already included
        } else {
          const accWords = committed.split(/\s+/)
          const finalWords = sFinal.split(/\s+/)
          let overlap = 0
          for (let len = Math.min(accWords.length, finalWords.length); len > 0; len--) {
            const suffix = accWords.slice(-len).join(' ').toLowerCase()
            const prefix = finalWords.slice(0, len).join(' ').toLowerCase()
            if (suffix === prefix) {
              overlap = len
              break
            }
          }
          if (overlap > 0) {
            committed = [...accWords, ...finalWords.slice(overlap)].join(' ')
          } else {
            committed = `${committed} ${sFinal}`
          }
        }
      }

      let full = committed
      if (sInterim) {
        if (!full.toLowerCase().endsWith(sInterim.toLowerCase())) {
          full = full ? `${full} ${sInterim}` : sInterim
        }
      }

      return { committed: committed.trim(), full: full.trim() }
    }

    const formatCandidateName = (text, candidateName) => {
      if (!text) return text
      const cleanName = (candidateName || candidateNameRef.current || '').trim()
      let formatted = text
      if (cleanName && cleanName.toLowerCase() !== 'candidate') {
        const escapedFull = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        formatted = formatted.replace(new RegExp(`\\b${escapedFull}\\b`, 'gi'), cleanName)
        const parts = cleanName.split(/\s+/).filter(p => p.length >= 2)
        parts.forEach(p => {
          const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          formatted = formatted.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), p)
        })
      }
      formatted = formatted.replace(/\bmyself\s+/gi, 'Myself ')
      formatted = formatted.replace(/\bmy name is\s+/gi, 'My name is ')
      formatted = formatted.replace(/\bi am\s+/gi, 'I am ')
      return formatted
    }

    if (rec) rec.onresult = ev => {
      if (!isListeningRef.current || isTTSPlayingRef.current) return
      
      // Candidate is actually producing words
      lastCandidateActiveTimeRef.current = Date.now()
      if (inactivityAlertCountRef.current > 0 && inactivityAlertCountRef.current < 3) {
        inactivityAlertCountRef.current = 0
        Swal.close()
      }

      let finalStr = '', interimStr = ''
      for (let i = 0; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) {
          finalStr += (ev.results[i][0].transcript || '').trim() + ' '
        } else {
          interimStr += ev.results[i][0].transcript || ''
        }
      }
      currentSessionFinalRef.current = finalStr.trim()
      interimTextRef.current = interimStr.trim()

      // ── Web Speech is now a LIVE PREVIEW ONLY ──
      // Whisper is the single source of truth for the committed transcript.
      // Web Speech results are kept in `liveInterimPreview` and shown as a
      // ghost text under the Whisper-committed text. This stops the two
      // pipelines from fighting each other on the display.
      const candidateName = candidateNameRef.current
      const cleanName = (candidateName || '').trim()
      const formattedFinal = formatCandidateName(finalStr.trim(), cleanName)
      const formattedInterim = formatCandidateName(interimStr.trim(), cleanName)

      // Only update the display if Whisper hasn't yet committed anything for
      // this session — otherwise Web Speech would clobber Whisper's text.
      const whisperVal = whisperTxRef.current.trim()
      if (!whisperVal) {
        // Whisper is silent — let Web Speech be the live display
        const combined = [formattedFinal, formattedInterim].filter(Boolean).join(' ').trim()
        if (combined) {
          currentTxRef.current = combined
          setTranscript(combined)
        }
      }
      // Always update the interim ghost text for live feedback
      setInterimText(formattedInterim || '')

      // Reset silence timer whenever speech is heard (3s of silence before auto-advance)
      hasSpokenThisSessionRef.current = true
      clearTimeout(silenceTimerRef.current)
      silenceTimerRef.current = setTimeout(() => {
        if (isListeningRef.current) {
          finishListening().then(fullAns => onFinish?.(fullAns))
        }
      }, 3000)

      clearTimeout(webSpeechWatchdogRef.current)
      // Chrome's continuous-recognition timer is approximately 60 seconds —
      // restart a fresh recognizer BEFORE that limit hits so the candidate
      // never sees a pause.
      webSpeechWatchdogRef.current = setTimeout(() => {
        if (isListeningRef.current && recognitionRef.current === rec) {
          try {
            rec.abort()
          } catch (_) { }
          // Defer one tick so the abort completes before we restart
          setTimeout(() => {
            if (isListeningRef.current) startListening(onFinish, true)
          }, 100)
        }
      }, 55000)
    }

    // ── Smart error handler ──
    if (rec) rec.onerror = (e) => {
      const err = e.error
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        console.error('SR permission denied:', err)
        return
      }

      // 'no-speech' / 'aborted' are normal on long pauses — let the
      // watchdog/onend cycle handle restart. Don't double-restart here.
      if (err === 'no-speech' || err === 'aborted') return

      // 'network' or other transient errors — restart after a brief delay
      if (isListeningRef.current) {
        setTimeout(() => {
          if (isListeningRef.current && !recognitionRef.current) {
            startListening(onFinish, true)
          }
        }, 250)
      }
    }

    // ── onend: restart fresh instance if still listening ──
    // NOTE: we no longer overwrite the Whisper-committed transcript here.
    // Web Speech results from this session are still kept in
    // `accumulatedTranscriptRef` so they get fed to the next Whisper chunk
    // via `mergeWhisperChunks`, but the displayed text is left alone.
    if (rec) rec.onend = () => {
      const { committed } = mergeTranscripts(
        accumulatedTranscriptRef.current,
        currentSessionFinalRef.current,
        interimTextRef.current
      )
      accumulatedTranscriptRef.current = committed
      currentSessionFinalRef.current = ''
      interimTextRef.current = ''

      // Only let Web Speech update the display when Whisper has not yet
      // produced any text for this turn.
      const whisperVal = whisperTxRef.current.trim()
      if (!whisperVal && committed) {
        const formatted = formatCandidateName(committed, candidateNameRef.current)
        currentTxRef.current = formatted
        setTranscript(formatted)
      }
      setInterimText('')

      if (!isListeningRef.current) return  // we stopped on purpose — don't restart

      // Defer the restart so we don't fight Chrome's own onend cycle
      setTimeout(() => {
        if (!isListeningRef.current) return
        // If the watchdog has already restarted, skip
        if (recognitionRef.current) return
        startListening(onFinish, true)
      }, 250)
    }

    if (rec) {
      try { rec.start() } catch (e) {
        console.warn('SR start error:', e)
      }
    }
  }, [finishListening, languageRef, cameraStreamRef, sendSttRequestWithRetry])

  // ── Handle one verbal answer ──────────────────────────────────────────────
  const handleAnswer = useCallback(async (answer, qIdx, fupCount) => {
    if (isTransitioningRef.current) return // Prevent any action if transitioning

    const qs = questionsRef.current
    const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']

    // Check intent
    const lowerAns = answer?.toLowerCase() || ''
    const isSkip = /(skip|next question|move to next|move on|next round)/.test(lowerAns)
    const isRepeat = /(repeat|come again|didn't understand|not understand|what did you say|say that again)/.test(lowerAns)

    if (isSkip) {
      unclearAnswerRetryRef.current = { key: '', count: 0 }
      addMsg('user', answer)
      const nextIdx = qIdx + 1
      if (!qs[nextIdx]) {
        aiSay(t.wrapUpVerbal, () => transitionToNextRoundRef.current?.())
      } else {
        setCurrentQIdx(nextIdx)
        aiSay(`${t.nextQuestion.replace('[X]', nextIdx + 1)}${qs[nextIdx].text}`, () => startListening(ans => handleAnswer(ans, nextIdx, 0)))
      }
      return
    }

    if (isRepeat) {
      addMsg('user', answer)
      const q = qs[qIdx]
      const prompt = `${t.intro.replace('[NAME]', sessionDetailRef.current?.candidate_name || 'there')}${q.text}` // simplified repeat
      aiSay(q.text, () => startListening(ans => handleAnswer(ans, qIdx, fupCount)))
      return
    }

    if (!answer?.trim()) {
      const retryKey = `${qIdx}:${fupCount}`
      const retryState = unclearAnswerRetryRef.current
      if (
        lastSttHadAudioRef.current
        && (lastSttFailedRef.current || !whisperTxRef.current.trim())
        && (retryState.key !== retryKey || retryState.count < 1)
      ) {
        unclearAnswerRetryRef.current = { key: retryKey, count: 1 }
        const retryPrompt = t.csNeedMore || 'I could not hear that clearly. Please try your answer once more, or say skip.'
        aiSay(retryPrompt, () => startListening(ans => handleAnswer(ans, qIdx, fupCount)))
        return
      }
      unclearAnswerRetryRef.current = { key: '', count: 0 }
      // 10s silence -> Skip to next question without AI saying anything
      const nextIdx = qIdx + 1
      if (!qs[nextIdx]) {
        transitionToNextRoundRef.current?.()
      } else {
        setCurrentQIdx(nextIdx)
        setTimeout(() => startListening(ans => handleAnswer(ans, nextIdx, 0)), 500)
      }
      return
    }
    unclearAnswerRetryRef.current = { key: '', count: 0 }
    addMsg('user', answer)

    // Save answer
    const q = questionsRef.current[qIdx]
    if (q && interviewIdRef.current) {
      const fd = new FormData()
      fd.append('interview_id', interviewIdRef.current)
      fd.append('question_id', q.id)
      fd.append('question_text', q.text)
      fd.append('answer_text', answer)
      fd.append('candidate_name', sessionDetailRef.current?.candidate_name || 'Candidate')
      let saved = false
      for (let attempt = 0; attempt < 2 && !saved; attempt += 1) {
        try {
          const response = await candidateFetch(`${API_BASE_URL}/save-answer`, { method: 'POST', body: fd })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          saved = true
        } catch (err) {
          if (attempt === 1) {
            console.warn('Voice answer save failed after retry:', err)
            await Swal.fire({
              title: 'Answer Not Saved',
              text: 'Your connection interrupted the save. Please retry your answer before continuing.',
              icon: 'error',
              background: '#161c2d',
              color: '#fff',
            })
            setAiStatus('idle')
            return
          }
          await new Promise(resolve => setTimeout(resolve, 600))
        }
      }
    }

    // Decide: follow-up or next question
    const checkAndGenerateFollowUp = async () => {
      const currentQ = qs[qIdx]
      const isCurrentFollowUp = currentQ && (
        String(currentQ.type).toLowerCase().includes('follow-up') ||
        String(currentQ.type).toLowerCase().includes('jd-based') ||
        fupCount > 0
      )

      if (qs.length < 22 && askedFollowUpsCountRef.current < 5 && !isCurrentFollowUp && answer.trim()) {
        setAiStatus('thinking')
        try {
          const res = await candidateFetch(`${API_BASE_URL}/generate-next-question`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              interview_id: interviewIdRef.current,
              current_question_id: Number(currentQ.id),
              answer_text: answer
            })
          })
          if (res.ok) {
            const data = await res.json()
            if (data && !data.skip_followup && (data.question || data.text)) {
              // Increment follow-up count
              const nextFupCount = askedFollowUpsCountRef.current + 1
              setAskedFollowUpsCount(nextFupCount)
              askedFollowUpsCountRef.current = nextFupCount

              // Sync to sessionStorage
              if (_sessionKey) {
                try {
                  const existing = JSON.parse(sessionStorage.getItem(_sessionKey) || '{}')
                  sessionStorage.setItem(_sessionKey, JSON.stringify({
                    ...existing,
                    askedFollowUpsCount: nextFupCount
                  }))
                } catch (_) { }
              }

              // Create the follow-up question object
              const newQ = {
                id: data.id,
                text: data.question || data.text,
                type: data.type || 'Follow-up',
                category: data.category || 'Deep Dive'
              }

              // Insert it at qIdx + 1 (unlimited questions)
              const updatedQs = [...qs]
              updatedQs.splice(qIdx + 1, 0, newQ)
              const cappedQs = updatedQs
              setQuestions(cappedQs)
              questionsRef.current = cappedQs
              setCurrentQIdx(qIdx + 1)

              // Set AI to speaking and say the question
              setAiStatus('speaking')
              const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']
              const acks = t.acks
              const ack = acks[Math.floor(Math.random() * acks.length)]

              aiSay(`${ack} ${newQ.text}`, () => startListening(ans => handleAnswer(ans, qIdx + 1, 1)))
              return
            }
          }
        } catch (err) {
          console.warn("Failed to generate AI follow-up, moving to next main question:", err)
        }
      }

      // If we skipped generating follow-up or the generation failed, proceed to next question
      proceedToNextQuestion()
    }

    const proceedToNextQuestion = () => {
      // Strict Round Progression on Time Expiration (Section 5.2):
      // When time is expired (countdown <= 0 or pinned at 00:00), candidate finished verbal answer.
      // Strictly advance to Round 2 or completion. NO new verbal questions may be served!
      if (isTimeExpiredRef.current || countdownRef.current <= 0) {
        transitionToNextRoundRef.current?.()
        return
      }

      // Next question
      setAnsweredCount(p => p + 1)
      const nextIdx = qIdx + 1

      // ── Lookahead Conveyor Belt: Pre-fetch next batch when <= 5 questions remain ──
      const iid = interviewIdRef.current
      if (iid && !isPrefetchingRef.current && qs.length - qIdx <= 5) {
        isPrefetchingRef.current = true
        const alreadyAskedIds = qs.map(q => String(q.id || '')).join(',')
        const fd = new FormData()
        fd.append('interview_id', iid)
        fd.append('asked_question_ids', alreadyAskedIds)
        fd.append('count', '6')
        candidateFetch(`${API_BASE_URL}/generate-more-questions`, { method: 'POST', body: fd })
          .then(r => r.json())
          .then(data => {
            if (data.questions && data.questions.length > 0) {
              setQuestions(prev => {
                const existingIds = new Set(prev.map(p => String(p.id || '')))
                const uniqueNew = data.questions.filter(q => !existingIds.has(String(q.id || '')))
                const updated = uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev
                questionsRef.current = updated
                return updated
              })
            }
          })
          .catch(() => { })
          .finally(() => { isPrefetchingRef.current = false })
      }

      if (!qs[nextIdx]) {
        // Check if we have pre-fetched questions ready
        const readyBatch = prefetchedQuestionsRef.current
        if (readyBatch && readyBatch.length > 0) {
          prefetchedQuestionsRef.current = []
          const newQs = [...qs, ...readyBatch]
          setQuestions(newQs)
          questionsRef.current = newQs
          setCurrentQIdx(nextIdx)
          const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']
          const acks = t.acks
          const transition = acks[Math.floor(Math.random() * acks.length)] + " "
          setTimeout(() => {
            aiSay(`${transition}${t.nextQuestion.replace('[X]', nextIdx + 1)}${newQs[nextIdx].text}`, () => startListening(ans => handleAnswer(ans, nextIdx, 0)))
          }, 500)
        } else if (isTimeExpiredRef.current || countdown <= 0) {
          // Time expired — proceed to next round or submission
          transitionToNextRoundRef.current?.()
        } else {
          // Time still remains on clock: trigger on-demand fetch without premature transition
          const alreadyAskedIds = qs.map(q => String(q.id || '')).join(',')
          const fd = new FormData()
          fd.append('interview_id', iid)
          fd.append('asked_question_ids', alreadyAskedIds)
          fd.append('count', '6')
          candidateFetch(`${API_BASE_URL}/generate-more-questions`, { method: 'POST', body: fd })
            .then(r => r.json())
            .then(data => {
              if (data.questions && data.questions.length > 0) {
                const newQs = [...qs, ...data.questions]
                setQuestions(newQs)
                questionsRef.current = newQs
                setCurrentQIdx(nextIdx)
                const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']
                const acks = t.acks
                const transition = acks[Math.floor(Math.random() * acks.length)] + " "
                aiSay(`${transition}${t.nextQuestion.replace('[X]', nextIdx + 1)}${newQs[nextIdx].text}`, () => startListening(ans => handleAnswer(ans, nextIdx, 0)))
              } else {
                transitionToNextRoundRef.current?.()
              }
            })
            .catch(() => { transitionToNextRoundRef.current?.() })
        }
      } else {
        setCurrentQIdx(nextIdx)
        const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']
        const acks = t.acks
        const transition = acks[Math.floor(Math.random() * acks.length)] + " "
        setTimeout(() => {
          aiSay(`${transition}${t.nextQuestion.replace('[X]', nextIdx + 1)}${qs[nextIdx].text}`, () => startListening(ans => handleAnswer(ans, nextIdx, 0)))
        }, 500)
      }
    }

    checkAndGenerateFollowUp()
  }, [addMsg, aiSay, startListening])
  // ── Inactivity / No Response Tracking ────────────────────────────────
  useEffect(() => {
    if (round !== 'verbal' && round !== 'coding' && round !== 'case_study') return

    // Pause inactivity timer if AI is speaking, system is saving, or TTS is playing
    if (aiStatus === 'speaking' || isTTSPlayingRef.current || isSaving) {
      lastCandidateActiveTimeRef.current = Date.now()
      return
    }

    const idleTime = Date.now() - lastCandidateActiveTimeRef.current
    // 2 minutes = 120000 ms
    if (idleTime > 120000) {
      if (inactivityAlertCountRef.current === 0) {
        inactivityAlertCountRef.current = 1
        lastCandidateActiveTimeRef.current = Date.now() // reset timer for the next alert window

        // Speak the warning
        speak("Are you there? Can I continue the interview?")
        
        Swal.fire({
          title: 'Not Responding',
          text: 'Are you there? Can I continue the interview?',
          icon: 'warning',
          confirmButtonText: 'Yes, continue',
          background: '#161c2d',
          color: '#fff',
          allowOutsideClick: false
        }).then((result) => {
          if (result.isConfirmed) {
            lastCandidateActiveTimeRef.current = Date.now()
            // Sequence only resets when candidate actually resumes responding via microphone
          }
        })
      } else if (inactivityAlertCountRef.current === 1) {
        inactivityAlertCountRef.current = 2
        lastCandidateActiveTimeRef.current = Date.now()
        speak("Still not responding. Please answer or the interview will be terminated.")
        
        Swal.fire({
          title: 'Still Not Responding',
          text: 'Please respond or the interview will be terminated.',
          icon: 'warning',
          confirmButtonText: 'Yes, continue',
          background: '#161c2d',
          color: '#fff',
          allowOutsideClick: false
        }).then((result) => {
          if (result.isConfirmed) {
            lastCandidateActiveTimeRef.current = Date.now()
            // Sequence only resets when candidate actually resumes responding via microphone
          }
        })
      } else if (inactivityAlertCountRef.current === 2) {
        inactivityAlertCountRef.current = 3
        speak("No response detected. Terminating interview.")

        Swal.fire({
          title: 'Interview Terminated',
          html: `
            <div style="display:flex; flex-direction:column; align-items:center; gap:16px; margin-top:8px;">
              <p style="color:#94a3b8; font-size:14px; margin:0; line-height:1.5; text-align:center;">
                No response detected after multiple warnings.<br/>
                <span style="color:#f87171; font-weight:600;">The interview is terminating.</span>
              </p>
              <div style="display:flex; align-items:center; justify-content:center; gap:16px; margin:12px 0; min-height:56px;">
                <div id="term-chip-1" style="width:52px; height:52px; border-radius:50%; background:#ef4444; color:#ffffff; display:flex; align-items:center; justify-content:center; font-size:26px; font-weight:800; box-shadow:0 0 24px rgba(239,68,68,0.7); transform:scale(1.15); transition:all 0.35s ease-out; opacity:1;">1</div>
                <div id="term-chip-2" style="width:52px; height:52px; border-radius:50%; background:#ef4444; color:#ffffff; display:flex; align-items:center; justify-content:center; font-size:26px; font-weight:800; box-shadow:0 0 24px rgba(239,68,68,0.7); transform:scale(0.5); transition:all 0.35s ease-out; opacity:0;">2</div>
                <div id="term-chip-3" style="width:52px; height:52px; border-radius:50%; background:#ef4444; color:#ffffff; display:flex; align-items:center; justify-content:center; font-size:26px; font-weight:800; box-shadow:0 0 24px rgba(239,68,68,0.7); transform:scale(0.5); transition:all 0.35s ease-out; opacity:0;">3</div>
              </div>
              <div style="font-size:14px; color:#cbd5e1; font-weight:600; letter-spacing:0.02em;">
                Terminating in: <span id="term-sequence-text" style="color:#f87171; font-weight:800; font-size:18px;">1</span>
              </div>
            </div>
          `,
          icon: 'error',
          background: '#161c2d',
          color: '#fff',
          allowOutsideClick: false,
          allowEscapeKey: false,
          showConfirmButton: false,
          customClass: {
            popup: 'border border-white/10 rounded-2xl shadow-2xl',
            title: 'text-xl font-bold text-white'
          },
          didOpen: (popup) => {
            let step = 1
            const chip1 = popup.querySelector('#term-chip-1')
            const chip2 = popup.querySelector('#term-chip-2')
            const chip3 = popup.querySelector('#term-chip-3')
            const seqText = popup.querySelector('#term-sequence-text')

            const intervalId = setInterval(() => {
              step += 1
              if (step === 2) {
                if (chip1) chip1.style.transform = 'scale(1)'
                if (chip2) {
                  chip2.style.opacity = '1'
                  chip2.style.transform = 'scale(1.15)'
                }
                if (seqText) seqText.innerText = '1, 2'
              } else if (step === 3) {
                if (chip2) chip2.style.transform = 'scale(1)'
                if (chip3) {
                  chip3.style.opacity = '1'
                  chip3.style.transform = 'scale(1.15)'
                }
                if (seqText) seqText.innerText = '1, 2, 3'
              }
            }, 1000)

            setTimeout(() => {
              clearInterval(intervalId)
              Swal.close()
              completeInterview({ isTimeout: true, reason: 'Terminated due to lack of response from candidate (3 alerts).' })
            }, 3000)
          }
        })
      }
    }
  }, [countdown])

  // ── Complete interview ────────────────────────────────────────────────────
  const completeInterview = useCallback(async (options = {}) => {
    // Fallback for legacy calls that pass a boolean (isTimeout)
    const isTimeout = typeof options === 'boolean' ? options : (options.isTimeout || false)

    if (submittingRef.current) return
    submittingRef.current = true
    isInterviewOverRef.current = true
    setIsSaving(true)

    //  Cross-tab dedup flag ───────────────────────────────────────
    // Set a sessionStorage flag so: (a) the pagehide beacon skips if this tab is uploading,
    // (b) a second browser tab sees the flag and skips its own /complete-session call.
    // Cleared on success or failure so future genuine re-opens are not blocked.
    const SUBMIT_FLAG = `submitting_pending_${linkId}`
    try { sessionStorage.setItem(SUBMIT_FLAG, String(Date.now())) } catch (_) { }

    const completionReason = typeof options === 'object' && options.reason ? options.reason : 'normal'

    integrityMetricsRef.current.reason = completionReason

    stopListening(); window.speechSynthesis?.cancel(); stopAudio()
    const iid = interviewIdRef.current
    const previousRound = roundRef.current

    // Switch UI to submitting immediately
    setRound('submitting')

    const message = isTimeout
      ? "Thank you for completing the interview. Please keep this tab open while we securely upload your video recordings."
      : "Thank you! Your interview is now complete. Please keep this browser window open while we upload your video recording and finalize your session.";

    // Speak asynchronously — fire-and-forget, don't await so we don't block submission
    aiSay(message)

    // ── Gracefully close the WebSocket before calling /complete-session ──────
    // Using code 1000 (normal closure) prevents the onclose handler from attempting
    // a reconnect. We null-out the ref so send() calls after this point are no-ops.
    if (wsRef.current && wsRef.current.readyState !== WebSocket.CLOSED) {
      try {
        wsRef.current.close(1000, 'interview complete')
      } catch (_) { /* ignore — socket may already be closing */ }
      wsRef.current = null
    }

    // STEP 1: Upload heavy recordings FIRST before marking session completed in DB!
    setUploadProgress(5)
    setUploadStatusText("Securing interview recordings...")
    try {
      await stopAndUploadRecording(iid)
    } catch (err) {
      console.error("Recording upload failed:", err)
      await candidateFetch(`${API_BASE_URL}/recording-upload-failure`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interview_id: iid, link_id: linkId }),
      }).catch(() => { })
      // Even if upload failed after 3 retries, continue to complete-session so answers are preserved
    }

    // STEP 2: Now that recordings are saved in DB, mark the session completed
    setUploadProgress(95)
    setUploadStatusText("Finalizing evaluation and candidate session...")
    try {
      const response = await candidateFetch(`${API_BASE_URL}/complete-session/${linkId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          warnings: warningsCountRef.current || warningsCount,
          reason: integrityMetricsRef.current.reason,
          total_tab_switches: integrityMetricsRef.current.tabSwitches,
          total_face_alerts: integrityMetricsRef.current.faceAlerts,
          total_noise_alerts: integrityMetricsRef.current.noiseAlerts,
          total_fullscreen_exits: integrityMetricsRef.current.fullscreenExits
        })
      })
      if (!response.ok) throw new Error(`Completion failed with status ${response.status}`)
    } catch (completionError) {
      console.error('Failed to complete voice interview:', completionError)
      submittingRef.current = false
      //  clear dedup flag on failure so the candidate can retry
      try { sessionStorage.removeItem(SUBMIT_FLAG) } catch (_) { }
      setRound(previousRound)
      Swal.fire({
        title: 'Submission Failed',
        text: 'Your interview could not be finalized. Please check your connection and try again.',
        icon: 'error',
        background: '#161c2d',
        color: '#fff',
      })
      return
    }

    setUploadProgress(100)
    setUploadStatusText("All set! Redirecting...")

    // Stop audio and mark done ONLY after upload finishes
    stopAudio()

    //  clean up persistence state ──────────────────────────────────────
    // Clear the cross-tab dedup flag now that submission is done.
    // Clear the sessionStorage round key so a future reload doesn’t restore 'verbal';
    // the server’s session_status=completed guard handles that case cleanly.
    try { sessionStorage.removeItem(SUBMIT_FLAG) } catch (_) { }
    try {
      if (_sessionKey) {
        const existing = JSON.parse(sessionStorage.getItem(_sessionKey) || '{}')
        delete existing.round
        delete existing.askedFollowUpsCount
        sessionStorage.setItem(_sessionKey, JSON.stringify(existing))
      }
    } catch (_) { }

    setRound('done')
    setIsSaving(false)
    
    speak("Thank you for your time. If you are shortlisted, our HR team will get back to you regarding the next steps.")
    setTimeout(() => {
      window.close()
      window.location.href = '/' // Fallback if close is blocked
    }, 8000)
  }, [stopListening, linkId, stopAndUploadRecording, warningsCount, stopAudio, aiSay])

  // ── Load coding/case study round questions ────────────────────────────────
  const transitionToNextRound = useCallback(async (isTimeout = false) => {
    if (submittingRef.current || isTransitioningRef.current) return
    isTransitioningRef.current = true
    stopListening(); window.speechSynthesis?.cancel()
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }

    const type = interviewType || sessionDetailRef.current?.interview_type || 'Technical'
    const itypeLower = String(type).trim().toLowerCase()
    const iid = interviewIdRef.current

    const isNonTech = itypeLower.includes('case') || itypeLower.includes('non-tech') || itypeLower.includes('non_tech') || itypeLower.includes('non technical')
    const isTech = !isNonTech && (itypeLower.includes('tech') || itypeLower.includes('coding'))

    if (isTech || isNonTech) {
      setAiStatus('thinking')
      setLoading(true) // Immediately show loading state to candidate
      const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']

      // Speak transition phrase and wait for it to finish in parallel with fetching
      const speakPromise = new Promise(resolve => {
        addMsg('ai', t.verbalComplete)
        speak(t.verbalComplete, resolve)
      })

      if (isTech) {
        try {
          const fetchPromise = candidateFetch(`${API_BASE_URL}/coding-round/start`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ interview_id: iid })
          }).then(r => r.json())

          const [_, data] = await Promise.all([speakPromise, fetchPromise])
          const task = data.coding_round?.task || {}
          const codingQ = {
            id: 'coding_1', type: 'coding', text: task.description || task.title || 'Implement the required function',
            codingTask: task, codingTests: data.tests || []
          }
          setCodingQuestion(codingQ)
          isTransitioningRef.current = false  // allow future transitions/retries
          setRound('coding')
          setLoading(false)
        } catch (err) {
          console.error("Coding round start failed:", err)
          isTransitioningRef.current = false  // allow retry
          setError('Failed to load coding round. Please retry.')
          setRound('error')
          setLoading(false)
        }
      } else {
        // Non-Technical → case study
        try {
          const fetchPromise = candidateFetch(`${API_BASE_URL}/case-study/start`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ interview_id: iid })
          }).then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            return res.json()
          })

          const [_, data] = await Promise.all([speakPromise, fetchPromise])
          const cqs = (data.case_study_round?.questions || []).map((q, i) => ({
            id: `cs_${i}`, type: 'case_study', text: q.text, caseStudyIndex: i
          }))
          setCaseStudyQuestions(cqs.length ? cqs : [{ id: 'cs_0', type: 'case_study', text: data.scenario || 'Present your business case.', caseStudyIndex: 0 }])
          isTransitioningRef.current = false  // allow future transitions/retries
          setRound('case_study')
          setLoading(false)
        } catch (err) {
          console.error('Case study start failed:', err)
          isTransitioningRef.current = false  // allow retry
          setError('Failed to load case study. Please retry.')
          setRound('error')
          setLoading(false)
        }
      }
    } else {
      completeInterview(isTimeout)
    }
  }, [interviewType, stopListening, aiSay, completeInterview])

  useEffect(() => {
    transitionToNextRoundRef.current = transitionToNextRound
  }, [transitionToNextRound])

  // ── Tab close protection while saving ────────────────────────────────────
  useEffect(() => {
    if (!isSaving && round !== 'submitting') return
    const handleBeforeUnload = (e) => {
      const msg = 'Your interview recordings are still being uploaded. Closing or refreshing now will abort your video submission. Please wait until upload reaches 100%.'
      e.preventDefault()
      e.returnValue = msg
      return msg
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isSaving, round])

  // ── Countdown (Time-Driven Model - Pins at 00:00) ──────────────────────────
  // Ticks during both 'verbal' (active Q&A) and 'waiting'
  useEffect(() => {
    if ((round !== 'verbal' && round !== 'waiting') || countdown <= 0) return
    const t = setInterval(() => setCountdown(p => {
      if (p <= 1) {
        clearInterval(t)
        setIsTimeExpired(true)
        isTimeExpiredRef.current = true
        return 0 // Pin at 00:00! DO NOT trigger abrupt round switch! Keep mic active.
      }
      return p - 1
    }), 1000)
    return () => clearInterval(t)
  }, [round])

  // Safety Overtime Guardrail: If candidate speaks or remains un-submitted for 120s past 00:00, auto-transition
  useEffect(() => {
    if (!isTimeExpired || round !== 'verbal') return
    const overtimeTimer = setTimeout(() => {
      console.warn("Safety overtime guardrail (120s) reached at 00:00 in Voice AI. Transitioning round.")
      transitionToNextRoundRef.current?.()
    }, 120000)
    return () => clearTimeout(overtimeTimer)
  }, [isTimeExpired, round])

  // ── Finish Early / Submit handler ─────────────────────────────────────────
  const handleFinishEarly = useCallback(() => {
    Swal.fire({
      title: 'Submit Interview?',
      html: '<p style="color:#94a3b8;font-size:14px">Are you sure you want to end and submit the interview now? Your answers will be saved.</p>',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Yes, Submit',
      cancelButtonText: 'Continue Interview',
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6366f1',
      background: '#0f172a',
      color: '#fff',
      customClass: {
        popup: 'border border-white/10 rounded-2xl shadow-2xl',
        title: 'text-xl font-bold text-white',
      }
    }).then(result => {
      if (result.isConfirmed) {
        completeInterview({ reason: 'early_exit' })
      }
    })
  }, [completeInterview])

  // ── Start verbal interview ────────────────────────────────────────────────
  const startInterview = useCallback(async () => {
    const recordingStarted = await startScreenRecording()
    if (!recordingStarted) return
    setRound('verbal')
    const q = questionsRef.current[0]
    if (!q) return
    const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']
    const introTemplate = t.intro
    const candidateName = sessionDetailRef.current?.candidate_name || 'there'
    const intro = introTemplate.replace('[NAME]', candidateName) + q.text
    setTimeout(() => aiSay(intro, () => startListening(ans => handleAnswer(ans, 0, 0))), 500)
  }, [aiSay, startListening, handleAnswer, startScreenRecording])

  // ── Proctoring: ESC + Tab + Screenshare ──────────────────────────────────
  // Helper to log proctoring events to backend
  const logProctoringAlert = useCallback((alertType, details = '') => {
    if (isInterviewOverRef.current || submittingRef.current || roundRef.current === 'submitting' || roundRef.current === 'done') {
      return
    }
    const alertMessages = {
      'multi_person': '👀 Multiple faces detected in frame!',
      'no_face': '👤 No face detected - please face the camera!',
      'phone': '📱 Mobile phone detected in frame!',
      'eye_contact': '👁️‍🗨️ Please maintain eye contact with the screen.',
      'tab_switch': '🚨 Tab switch detected!',
      'screenshot_shortcut': '📸 Screenshots are not allowed during this interview.',
      'devtools_attempt': '🔧 Developer tools access detected!',
      'save_attempt': '💾 Page save attempt detected!',
      'clipboard_attempt': '📋 Copying or pasting is not allowed.',
      'print_attempt': '🖨️ Printing is not allowed.',
      'devtools_open': '🔧 Developer tools are not allowed during the interview.',
      'window_blur': 'Switching applications is not allowed.',
      'multi_monitor': 'Multiple monitors detected — please use a single display.',
      'lip_sync': 'Audio detected without matching lip movement',
      'noise_alert': 'Continuous background noise detected.',
      'background_noise': 'Continuous background noise detected.',
    }
    const displayMsg = alertMessages[alertType] || details || `Proctoring alert: ${alertType}`

    const isFaceAlert = ['multi_person', 'no_face', 'phone', 'eye_contact'].includes(alertType)
    const isLipSyncAlert = alertType === 'lip_sync'
    const isNoiseAlert = alertType === 'background_noise' || alertType === 'noise_alert'

    if (isFaceAlert) {
      integrityMetricsRef.current.faceAlerts += 1
      const text = details || alertMessages[alertType] || 'Face alert'
      clearTimeout(proctoringAlertTimerRef.current)
      setProctoringAlert(text)
      proctoringAlertTimerRef.current = setTimeout(() => setProctoringAlert(''), 4000)
    } else if (isLipSyncAlert) {
      const text = 'Audio detected without matching lip movement'
      clearTimeout(proctoringAlertTimerRef.current)
      setProctoringAlert(text)
      proctoringAlertTimerRef.current = setTimeout(() => setProctoringAlert(''), 4000)
    } else if (isNoiseAlert) {
      integrityMetricsRef.current.noiseAlerts += 1
      clearTimeout(showNoiseBannerTimerRef.current)
      setShowNoiseBanner(true)
      showNoiseBannerTimerRef.current = setTimeout(() => setShowNoiseBanner(false), 4000)
    } else if (alertType === 'tab_switch') {
      integrityMetricsRef.current.tabSwitches += 1
      clearTimeout(securityMessageTimerRef.current)
      setSecurityMessage('Tab switch detected!')
      securityMessageTimerRef.current = setTimeout(() => setSecurityMessage(''), 4000)
    } else if (alertType === 'fullscreen_exit') {
      integrityMetricsRef.current.fullscreenExits += 1
      clearTimeout(securityMessageTimerRef.current)
      setSecurityMessage('Fullscreen mode exited!')
      securityMessageTimerRef.current = setTimeout(() => setSecurityMessage(''), 4000)
    } else {
      clearTimeout(securityMessageTimerRef.current)
      setSecurityMessage(details || displayMsg)
      securityMessageTimerRef.current = setTimeout(() => setSecurityMessage(''), 4000)
    }

    clearTimeout(securityAlertTimerRef.current)
    setSecurityAlert(displayMsg)
    securityAlertTimerRef.current = setTimeout(() => setSecurityAlert(''), 4500)

    setWarningsCount(p => {
      const newCount = isFaceAlert ? p + 1 : p
      warningsCountRef.current = newCount
      setProctoringState(prev => ({ ...prev, lastAlertType: alertType }))

      const ts = new Date().toISOString()

      // 1. Send via WebSocket (real-time admin dashboard)
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          action: 'save_proctoring_alert',
          interview_id: interviewIdRef.current,
          link_id: linkId,
          alert_type: alertType,
          details,
          warnings_count: newCount,
          timestamp: ts,
        }))
      }

      // 2. POST to unified violation endpoint (persistent DB record)
      // Fire-and-forget — we don't block the alert flow on network latency.
      candidateFetch(`${API_BASE_URL}/proctoring/violation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          interview_id: interviewIdRef.current || '',
          link_id: linkId || '',
          candidate_id: sessionDetailRef.current?.candidate_id || '',
          violation_type: alertType,
          details: details || displayMsg,
          timestamp: ts,
        }),
      }).catch(() => {
        // Fallback to legacy endpoint if new one is unavailable
        if (interviewIdRef.current) {
          candidateFetch(`${API_BASE_URL}/session/${interviewIdRef.current}/violation`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: alertType, count: newCount, timestamp: ts, details }),
          }).catch(() => { })
        }
      })

      return newCount
    })
  }, [linkId])

  const showRestartScreenSharePrompt = useCallback((initialCount, initialHint = '') => {
    const openPrompt = (count, errorHint = '') => {
      if (isInterviewOverRef.current || submittingRef.current || roundRef.current === 'submitting' || roundRef.current === 'done') {
        isScreenShareModalOpenRef.current = false
        return
      }
      const safeHint = errorHint ? String(errorHint).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : ''
      const hintHtml = safeHint
        ? `<p style="color:#f59e0b;font-size:13px;margin-top:8px;">${safeHint}</p>`
        : ''

      Swal.fire({
        icon: 'warning',
        title: 'Screen Sharing Stopped',
        html: `<p>Please restart screen sharing to continue.<br/><span style="color:#ef4444;font-weight:bold">Warning ${count}/3 — Interview will be terminated after 3 violations.</span></p>${hintHtml}`,
        confirmButtonColor: '#4f46e5',
        confirmButtonText: 'Restart Screen Share',
        width: '460px',
        allowOutsideClick: false,
        allowEscapeKey: false,
        customClass: { container: '!z-[99999]' },
      }).then(async (result) => {
        if (isInterviewOverRef.current || submittingRef.current || roundRef.current === 'submitting' || roundRef.current === 'done') {
          isScreenShareModalOpenRef.current = false
          return
        }
        if (result.isConfirmed) {
          const res = await restartVoiceScreenShare()
          if (res.ok) {
            isScreenShareModalOpenRef.current = false
            return
          }
          openPrompt(count, res.error)
        } else {
          openPrompt(count)
        }
      })
    }
    openPrompt(initialCount, initialHint)
  }, [restartVoiceScreenShare])

  // Handle screenshare track ending
  const handleScreenShareViolation = useCallback(() => {
    if (
      isInterviewOverRef.current ||
      submittingRef.current ||
      roundRef.current === 'submitting' ||
      roundRef.current === 'done' ||
      isScreenShareModalOpenRef.current
    ) {
      return
    }

    screenShareViolationsRef.current += 1
    const count = screenShareViolationsRef.current
    integrityMetricsRef.current.tabSwitches += 1
    logProctoringAlert('screenshare_stopped', `Violation #${count}`)

    if (count >= 3) {
      Swal.fire({
        icon: 'info',
        title: 'Thank You',
        text: 'Thank you for your time. If you are shortlisted, our HR team will get back to you regarding the next steps.',
        showConfirmButton: false,
        timer: 8000,
        width: '460px',
        allowOutsideClick: false,
        allowEscapeKey: false,
        customClass: { container: '!z-[99999]' },
      })
      completeInterview({ isTimeout: true, reason: 'Terminated due to screen sharing violations.' })
    } else {
      isScreenShareModalOpenRef.current = true
      showRestartScreenSharePrompt(count)
    }
  }, [logProctoringAlert, completeInterview, showRestartScreenSharePrompt])

  // Keep the stable ref in sync
  useEffect(() => {
    screenShareViolationHandlerRef.current = handleScreenShareViolation
  }, [handleScreenShareViolation])

  useEffect(() => {
    // Tab switch / focus loss counter — auto-end after 3 strikes
    let focusLossCount = 0
    const MAX_FOCUS_LOSSES = 3
    let isFocusLossModalOpen = false

    // Strict Focus Loss detection (handles both tab switching and clicking other apps/split-screen)
    const handleFocusLoss = (e) => {
      // Prevent double counting if both blur and visibilitychange fire closely
      if (isFocusLossModalOpen) return

      const isHidden = e.type === 'visibilitychange' && document.hidden
      const isBlurred = e.type === 'blur'

      if (!isInterviewOverRef.current && (isHidden || isBlurred) && round !== 'done' && round !== 'intro' && round !== 'pre_checks' && round !== 'submitting') {
        focusLossCount++
        isFocusLossModalOpen = true
        logProctoringAlert('tab_switch', `Focus loss #${focusLossCount}`)

        if (focusLossCount > MAX_FOCUS_LOSSES) {
          // Auto-end interview after too many violations
          Swal.fire({
            icon: 'info',
            title: 'Thank You',
            text: 'Thank you for your time. If you are shortlisted, our HR team will get back to you regarding the next steps.',
            showConfirmButton: false,
            timer: 8000,
            allowOutsideClick: false,
          })
          completeInterview({ isTimeout: true, reason: 'Terminated due to multiple tab switching or background app usage.' })
        } else {
          Swal.fire({
            icon: 'warning',
            title: `⚠️ Background Activity Detected! (${focusLossCount}/${MAX_FOCUS_LOSSES})`,
            text: `Please do not switch tabs, click outside the window, or use other applications. You have ${MAX_FOCUS_LOSSES - focusLossCount} warning(s) remaining before the interview is automatically ended.`,
            confirmButtonColor: '#ef4444',
            confirmButtonText: 'I Understand',
            timer: 8000,
            timerProgressBar: true,
          }).then(() => {
            isFocusLossModalOpen = false
          })
        }
      }
    }

    // Fullscreen change detection with interactive modal
    const isFsActive = () => !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    )

    const handleFullscreenChange = async () => {
      if (round === 'coding') return
      if (!isFsActive() && round !== 'done' && round !== 'pre_checks' && round !== 'intro' && round !== 'submitting') {
        logProctoringAlert('fullscreen_exit', 'User exited fullscreen')

        Swal.fire({
          icon: 'warning',
          title: '⚠️ Fullscreen Required',
          text: 'Exiting fullscreen mode is not allowed during the interview.',
          showCancelButton: true,
          confirmButtonText: 'Enable full screen mode',
          cancelButtonText: 'Exit interview',
          allowOutsideClick: false,
          allowEscapeKey: false
        }).then((result) => {
          if (result.isConfirmed) {
            const elem = document.documentElement
            if (elem.requestFullscreen) {
              elem.requestFullscreen().catch(() => { })
            } else if (elem.webkitRequestFullscreen) {
              elem.webkitRequestFullscreen().catch(() => { })
            } else if (elem.msRequestFullscreen) {
              elem.msRequestFullscreen().catch(() => { })
            }
          } else {
            completeInterview({ isTimeout: true, reason: 'Terminated due to fullscreen mode exit.' })
          }
        })
      }
    }

    // Verify fullscreen state immediately when entering an active round
    handleFullscreenChange()

    document.addEventListener('visibilitychange', handleFocusLoss)
    window.addEventListener('blur', handleFocusLoss)
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange)

    return () => {
      // NOTE: We DO NOT call window.speechSynthesis?.cancel() here anymore.
      // This cleanup function was accidentally getting triggered whenever a proctoring
      // alert changed the completeInterview or logProctoringAlert reference, muting the AI.
      document.removeEventListener('visibilitychange', handleFocusLoss)
      window.removeEventListener('blur', handleFocusLoss)
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange)
    }
    // We intentionally omit logProctoringAlert and completeInterview to prevent re-bind loops muting the AI.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopListening, round])

  // Use Centralized AI Proctoring Hook
  const proctoring = useProctoring({
    videoRef: candidateVideoRef,
    sessionId: interviewId,
    enabled: round !== 'done' && round !== 'pre_checks' && round !== 'intro' && round !== 'submitting',
    maxAlerts: 20,
    onViolation: (v) => {
      logProctoringAlert(v.type, v.message)
    },
    onTerminate: (v) => completeInterview({ isTimeout: true, reason: v?.message || 'Terminated due to multiple AI proctoring alerts (Face/Camera violations).' })
  })

  useEffect(() => {
    if (setProctoringState) {
      setProctoringState(proctoring)
    }
  }, [
    proctoring.faceVisible,
    proctoring.modelsReady,
    proctoring.faceCount,
    proctoring.multiFace,
    proctoring.phoneDetected,
    proctoring.eyeContactLost,
    setProctoringState
  ])

  // ── Screenshot / snipping-tool deterrence ────────────────────────────
  useScreenshotProtection({
    enabled: round !== 'done' && round !== 'pre_checks' && round !== 'intro' && round !== 'submitting',
    onAttempt: (v) => {
      const message = 'Screenshots are not allowed during this interview.'
      logProctoringAlert(v.type, message)
    },
  })

  // ── Browser exam security (copy/paste blocking, DevTools, window blur, multi-monitor) ──
  useExamSecurity({
    enabled: !isInterviewOverRef.current && round !== 'done' && round !== 'pre_checks' && round !== 'intro' && round !== 'submitting',
    onViolation: ({ type, message }) => {
      logProctoringAlert(type, message)
    },
  })

  // ── Lip-sync anomaly detection ──
  const candidateAudioRmsRef = useRef(0)
  const lipSyncStreakRef = useRef(0)
  const lipSyncCooldownRef = useRef(0)
  const recentMouthScoresRef = useRef([])

  // ── Continuous live microphone audio analyzer for lip-sync & noise detection ──
  useEffect(() => {
    if (round === 'done' || round === 'pre_checks' || round === 'submitting') return
    const stream = cameraStreamRef.current
    if (!stream) return
    const audioTracks = stream.getAudioTracks().filter(t => t.readyState === 'live')
    if (audioTracks.length === 0) return

    let actx = null
    let rafId = null
    let isCancelled = false
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      actx = new AudioCtx()
      const source = actx.createMediaStreamSource(new MediaStream(audioTracks))
      const analyser = actx.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      const buf = new Float32Array(analyser.fftSize)

      const tick = () => {
        if (isCancelled) return
        analyser.getFloatTimeDomainData(buf)
        let sumSq = 0
        for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i]
        const rms = Math.sqrt(sumSq / buf.length)

        // Envelope peak-hold decay
        candidateAudioRmsRef.current = Math.max(rms, (candidateAudioRmsRef.current || 0) * 0.92)

        // Dispatch for visualizer
        window.dispatchEvent(new CustomEvent('candidate_audio_rms', { detail: rms }))

        rafId = requestAnimationFrame(tick)
      }
      tick()
    } catch (e) {
      console.warn('Continuous mic audio analyzer error:', e)
    }

    return () => {
      isCancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      try { actx?.close() } catch (_) { }
    }
  }, [round])

  useEffect(() => {
    const handleRms = (e) => {
      const val = e.detail || 0
      candidateAudioRmsRef.current = Math.max(val, (candidateAudioRmsRef.current || 0) * 0.92)
    }
    window.addEventListener('candidate_audio_rms', handleRms)
    return () => window.removeEventListener('candidate_audio_rms', handleRms)
  }, [])

  // Track lip sync anomaly (Calibrated: requires sustained loud voice while mouth has zero variance and is sealed shut)
  useEffect(() => {
    if (round === 'done' || round === 'pre_checks' || round === 'intro' || round === 'submitting') return
    // Suppress when AI is speaking (TTS active) to prevent AI speaker audio bleed
    if (isTTSPlayingRef?.current) {
      if (lipSyncStreakRef) lipSyncStreakRef.current = 0
      recentMouthScoresRef.current = []
      return
    }

    // Only monitor lip sync when a single candidate face is clearly visible
    if (!proctoring?.faceVisible || (proctoring.faceCount !== undefined && proctoring.faceCount !== 1)) {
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
    const isAudioActive = (candidateAudioRmsRef.current || 0) > 0.12

    // If candidate's mouth is opening or actively moving/varying, or audio is silent -> RESET streak immediately!
    if (currentJaw >= 0.010 || maxRecentMouth >= 0.012 || mouthVariance >= 0.004 || !isAudioActive) {
      if (lipSyncStreakRef) lipSyncStreakRef.current = 0
      return
    }

    // Anomaly: Loud sustained voice detected while candidate's mouth has zero movement and is sealed shut
    const now = Date.now()
    if (now > (lipSyncCooldownRef.current || 0)) {
      lipSyncStreakRef.current += 1
    }

    // Require at least 22 consecutive frames (~8-9s) of continuous third-party voice with completely motionless closed lips
    if (lipSyncStreakRef.current >= 22) {
      lipSyncCooldownRef.current = now + 15000
      lipSyncStreakRef.current = 0
      recentMouthScoresRef.current = []
      logProctoringAlert('lip_sync', 'Audio detected without matching lip movement')
    }
  }, [
    proctoring?.jawOpenScore,
    proctoring?.faceVisible,
    proctoring?.faceCount,
    round,
    logProctoringAlert
  ])

  const heartbeatStateRef = useRef(null)
  useEffect(() => {
    heartbeatStateRef.current = {
      round,
      currentQIdx,
      totalQuestions: questions.length || 0,
      proctoringState,
      warningsCount,
    }
  }, [round, currentQIdx, questions.length, proctoringState, warningsCount])

  useEffect(() => {
    if (!linkId || !monitoringToken) return

    const captureSnapshot = () => {
      const video = candidateVideoRef.current
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * canvas.width))
        const ctx = canvas.getContext('2d')
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/jpeg', 0.55)
      } catch (_) {
        return null
      }
    }

    //  Use AbortController to prevent fetch from hanging indefinitely
    const HEARTBEAT_TIMEOUT_MS = 8000
    const HEARTBEAT_FAIL_THRESHOLD = 3 // consecutive failures before warning

    const sendHeartbeat = () => {
      const current = heartbeatStateRef.current
      if (!current || current.round === 'done' || current.round === 'pre_checks' || current.round === 'intro') return
      if (!['verbal', 'coding', 'case_study'].includes(current.round)) return
      const currentProctoring = current.proctoringState || {}
      const alertTypes = []
      if (currentProctoring.multiFace) alertTypes.push('multi_person')
      if (currentProctoring.faceVisible === false) alertTypes.push('no_face')
      if (currentProctoring.phoneDetected) alertTypes.push('phone')
      if (currentProctoring.eyeContactLost) alertTypes.push('eye_contact')
      if (currentProctoring.lastAlertType) alertTypes.push(currentProctoring.lastAlertType)

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), HEARTBEAT_TIMEOUT_MS)

      fetch(`${API_BASE_URL}/live-heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${monitoringToken}`,
        },
        body: JSON.stringify({
          link_id: linkId,
          snapshot_dataurl: captureSnapshot(),
          current_question: current.currentQIdx + 1,
          total_questions: current.totalQuestions,
          tab_active: !document.hidden,
          face_visible: currentProctoring.faceVisible,
          proctoring_alerts: current.warningsCount,
          alert_types: [...new Set(alertTypes)],
          round_type: current.round,
          last_alert_type: currentProctoring.lastAlertType || null,
          face_count: currentProctoring.faceCount || 0,
          multi_face: !!currentProctoring.multiFace,
          phone_detected: !!currentProctoring.phoneDetected,
          eye_contact_lost: !!currentProctoring.eyeContactLost
        })
      })
        .then(() => {
          clearTimeout(timeoutId)
          // Reset failure counter on success
          heartbeatFailCountRef.current = 0
        })
        .catch((err) => {
          clearTimeout(timeoutId)
          // Silently absorb AbortError (timed out) and network failures
          // but count consecutive failures to warn the candidate
          const failCount = heartbeatFailCountRef.current + 1
          heartbeatFailCountRef.current = failCount
          if (failCount === HEARTBEAT_FAIL_THRESHOLD) {
            Swal.fire({
              icon: 'warning',
              title: 'Connection Issue',
              text: 'Having trouble reaching the server. Please check your internet connection. Your interview is still in progress.',
              toast: true,
              position: 'top-end',
              showConfirmButton: false,
              timer: 6000,
              background: '#161c2d',
              color: '#fff',
            })
          }
        })
    }

    sendHeartbeat()
    const heartbeatInterval = setInterval(sendHeartbeat, 5000)
    return () => clearInterval(heartbeatInterval)
  }, [linkId, monitoringToken])

  // (Removed old round === 'verbal' useEffect for video srcObject, handled by callback ref now)

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER — delegate to sub-components for coding/case study
  // ─────────────────────────────────────────────────────────────────────────────

  const itypeLower = String(interviewType || sessionDetail?.interview_type || 'Technical').trim().toLowerCase()
  const isNonTechRound = itypeLower.includes('case') || itypeLower.includes('non-tech') || itypeLower.includes('non_tech') || itypeLower.includes('non technical')
  const isTechRound = !isNonTechRound && (itypeLower.includes('tech') || itypeLower.includes('coding'))
  const hasSecondRound = isTechRound || isNonTechRound

  const candidateVideoElement = (
    <>
      <ProctoringAlerts
        faceAlertCount={warningsCountRef.current || warningsCount}
        noiseAlertCount={integrityMetricsRef.current.noiseAlerts}
        showNoiseBanner={showNoiseBanner}
        securityMessage={securityMessage}
        proctoringAlert={proctoringAlert}
        modelsFailed={proctoring?.modelsFailed}
      />
      <div
        style={{
          position: 'fixed',
          bottom: '16px',
          left: '16px',
          width: '128px',
          height: '96px',
          borderRadius: '12px',
          overflow: 'hidden',
          border: proctoringAlert ? '2px solid #ef4444' : '2px solid rgba(99,102,241,0.5)',
          zIndex: 50,
          boxShadow: proctoringAlert ? '0 0 20px rgba(239,68,68,0.6)' : '0 4px 16px rgba(0,0,0,0.5)',
          background: '#000',
          transition: 'all 0.3s ease',
        }}
      >
        <video
          ref={attachVideo}
          playsInline
          muted
          autoPlay
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            pointerEvents: 'none',
            transform: 'scaleX(-1)', // mirror effect
          }}
        />
        {/* Live indicator */}
        <div style={{ position: 'absolute', bottom: '4px', left: '4px', background: '#ef4444', color: '#fff', fontSize: '9px', fontWeight: 'bold', padding: '1px 6px', borderRadius: '999px', display: 'flex', alignItems: 'center', gap: '3px', pointerEvents: 'none' }}>
          <span style={{ width: '5px', height: '5px', background: '#fff', borderRadius: '50%', display: 'inline-block' }} /> LIVE
        </div>
        {/* Face alert count badge */}
        {(warningsCountRef.current > 0 || warningsCount > 0) && (
          <div style={{ position: 'absolute', top: '4px', left: '4px', background: 'rgba(220,38,38,0.9)', color: '#fff', fontSize: '9px', fontWeight: 'bold', padding: '1px 6px', borderRadius: '999px', pointerEvents: 'none' }}>
            👁️ {warningsCountRef.current || warningsCount}/20
          </div>
        )}
        {/* Alert Overlay matching standard interview */}
        {proctoringAlert && (
          <div style={{
            position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.85)',
            color: '#ef4444', display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', padding: '6px',
            textAlign: 'center', zIndex: 10, pointerEvents: 'none',
          }}>
            <span style={{ fontSize: '18px', marginBottom: '2px' }}>⚠️</span>
            <div style={{ fontSize: '10px', fontWeight: 'bold', lineHeight: 1.2 }}>{proctoringAlert}</div>
          </div>
        )}
      </div>
    </>
  )

  if (round === 'coding' && codingQuestion) {
    return (
      <>
        <ErrorBoundary>
          <React.Suspense fallback={<div className="flex h-screen items-center justify-center text-white text-xl bg-[#0a0f1e]">Loading coding environment...</div>}>
            <VoiceCodingRound question={codingQuestion} interviewId={interviewId} linkId={linkId} duration={roundDuration} warningsCount={warningsCount}
              sessionDetail={{
                ...sessionDetail,
                voice_clone: voiceCloningEnabledRef.current ?? sessionDetail?.voice_clone,
                custom_voice_id: voiceCloneIdRef.current || sessionDetail?.custom_voice_id
              }} language={language} wsRef={wsRef} onComplete={() => {
                const type = interviewType
                if (type === 'Non-Technical') {
                  // fetch case study after coding
                  candidateFetch(`${API_BASE_URL}/case-study/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ interview_id: interviewId }) })
                    .then(r => r.json()).then(data => {
                      const cqs = (data.case_study_round?.questions || []).map((q, i) => ({ id: `cs_${i}`, type: 'case_study', text: q.text || q.scenario || '', caseStudyIndex: i }))
                      setCaseStudyQuestions(cqs); setRound('case_study')
                    }).catch(() => completeInterview())
                } else {
                  completeInterview()
                }
              }} />
          </React.Suspense>
        </ErrorBoundary>
        {candidateVideoElement}
      </>
    )
  }

  if (round === 'case_study' && caseStudyQuestions.length) {
    return (
      <>
        <ErrorBoundary>
          <React.Suspense fallback={<div className="flex h-screen items-center justify-center text-white text-xl bg-[#0a0f1e]">Loading case study environment...</div>}>
            <VoiceCaseStudy question={caseStudyQuestions[0]} allQuestions={caseStudyQuestions} duration={roundDuration}
              interviewId={interviewId} linkId={linkId} sessionDetail={sessionDetail}
              language={language} wsRef={wsRef} onComplete={completeInterview} />
          </React.Suspense>
        </ErrorBoundary>
        {candidateVideoElement}
      </>
    )
  }

  if (loading) return (
    <div className="min-h-screen bg-[#0a0f1e] flex flex-col items-center justify-center text-white gap-5">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center animate-pulse">
        <i className="fas fa-microphone text-2xl" />
      </div>
      <p className="text-slate-400 text-sm animate-pulse">Setting up your AI Interview...</p>
    </div>
  )

  if (error || round === 'error') return (
    <div className="min-h-screen bg-[#0a0f1e] flex flex-col items-center justify-center text-white px-6 text-center gap-6">
      <div className="w-16 h-16 rounded-full bg-rose-500/10 border-2 border-rose-500/40 flex items-center justify-center">
        <i className="fas fa-exclamation-triangle text-2xl text-rose-400" />
      </div>
      <h2 className="text-xl font-bold">Session Error</h2>
      <p className="text-slate-400 max-w-md">{error}</p>
      {round === 'error' && (
        <button onClick={() => { setRound('pre_checks'); setError(null); transitionToNextRound(); }} className="px-6 py-2.5 bg-indigo-500 hover:bg-indigo-600 rounded-lg font-bold text-sm transition-colors mt-4">
          <i className="fas fa-redo mr-2"></i>Retry
        </button>
      )}
    </div>
  )

  if (round === 'submitting') return (
    <div className="min-h-screen bg-[#0a0f1e] flex flex-col items-center justify-center text-white px-6 text-center select-none">
      <div className="w-full max-w-md bg-slate-900/90 border border-indigo-500/30 rounded-3xl p-8 backdrop-blur-xl shadow-[0_0_50px_rgba(99,102,241,0.25)] flex flex-col items-center gap-6">
        <div className="relative w-20 h-20 flex items-center justify-center">
          <div className="absolute inset-0 rounded-full border-4 border-indigo-500/20 border-t-indigo-500 animate-spin" />
          <div className="w-14 h-14 rounded-full bg-indigo-500/10 flex items-center justify-center shadow-inner">
            <RefreshCw size={26} className="animate-spin text-indigo-400" />
          </div>
        </div>

        <div>
          <h2 className="text-xl font-bold tracking-tight text-white">Uploading Interview & Video Recordings</h2>
          <p className="text-xs text-indigo-300 font-medium mt-1">
            {uploadStatusText || 'Securing your camera and screen telemetry...'}
          </p>
        </div>

        {/* Real-time Progress Bar */}
        <div className="w-full">
          <div className="flex justify-between items-center text-xs mb-2">
            <span className="text-slate-400 font-medium">Upload Progress</span>
            <span className="text-indigo-400 font-bold">{uploadProgress}%</span>
          </div>
          <div className="w-full h-3 bg-slate-800/80 rounded-full overflow-hidden p-0.5 border border-slate-700">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-400 rounded-full transition-all duration-300 ease-out shadow-[0_0_12px_rgba(99,102,241,0.6)]"
              style={{ width: `${Math.max(5, Math.min(100, uploadProgress))}%` }}
            />
          </div>
        </div>

        {/* Prominent Safety Notice */}
        <div className="w-full bg-amber-500/15 border border-amber-500/40 rounded-2xl p-4 flex items-start gap-3 text-left shadow-lg">
          <div className="w-2.5 h-2.5 rounded-full bg-amber-400 mt-1 shrink-0 animate-ping" />
          <div className="text-xs text-amber-200 leading-relaxed">
            <strong className="text-amber-300 font-bold block mb-1">⚠️ DO NOT CLOSE OR REFRESH THIS TAB</strong>
            Please wait until the progress bar reaches 100%. Closing your browser or switching off your device now will abort your video recording upload. You will see a green confirmation screen once it is safe to exit.
          </div>
        </div>
      </div>
    </div>
  )

  // ── Waiting screen: all questions answered, timer still running ───────────
  // Camera, mic, WebSocket, and proctoring remain fully active.
  // The countdown above continues ticking and triggers submission when it hits zero.
  if (round === 'waiting') return (
    <div className="h-screen w-screen overflow-hidden bg-[#07091a] flex flex-col text-white" style={{ fontFamily: "'Inter',sans-serif" }}>
      {/* Security Alert Pill */}
      {securityAlert && createPortal(
        <div role="alert" style={{
          position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)',
          zIndex: 99999, display: 'flex', alignItems: 'center', gap: 10,
          padding: '10px 18px', borderRadius: 999, fontSize: 13, fontWeight: 500,
          whiteSpace: 'nowrap', pointerEvents: 'none',
          background: 'rgba(22,10,10,0.88)', backdropFilter: 'blur(14px)',
          border: '1px solid rgba(239,68,68,0.35)', color: '#fca5a5',
          boxShadow: '0 4px 24px rgba(0,0,0,0.25)',
          animation: 'alertSlideDown 0.25s cubic-bezier(0.34,1.56,0.64,1) forwards',
        }}>
          <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: '50%', background: 'rgba(239,68,68,0.2)', color: '#ef4444', flexShrink: 0 }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
          </span>
          <span style={{ fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.05em', opacity: 0.75, marginRight: 2 }}>Security</span>
          {securityAlert}
        </div>,
        document.body
      )}

      {/* Header with live timer */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-white/6 bg-[#0a0f1e]/90 backdrop-blur sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center">
            <i className="fas fa-brain text-sm text-white" />
          </div>
          <span className="font-black tracking-tight">HireIQ <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-purple-400 font-medium">Voice AI</span></span>
          <span className="ml-2 text-xs font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-full px-2.5 py-0.5 uppercase tracking-widest">
            <i className="fas fa-hourglass-half mr-1" />Waiting
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className={`text-sm font-mono font-bold px-4 py-1.5 rounded-full border ${
            isTimeExpired || countdown <= 0
              ? 'border-amber-500/50 text-amber-400 bg-amber-500/10 animate-pulse'
              : countdown < 300
                ? 'border-rose-500/50 text-rose-400 bg-rose-500/10'
                : 'border-indigo-500/30 text-indigo-300 bg-indigo-500/10'
          }`}>
            <i className="fas fa-clock mr-2" />
            {isTimeExpired || countdown <= 0 ? '00:00 (Finishing current answer)' : fmt(countdown)}
          </div>
          {warningsCount > 0 && (
            <div className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-400 text-xs font-bold" title={`${warningsCount} proctoring alert${warningsCount > 1 ? 's' : ''} detected`}>
              <i className="fas fa-exclamation-triangle text-[10px]" />{warningsCount}
            </div>
          )}
        </div>
      </header>

      {/* Center content */}
      <div className="flex-1 flex flex-col items-center justify-center gap-8 px-6">
        <style>{`
          @keyframes waiting-pulse { 0%,100%{transform:scale(1);opacity:.7} 50%{transform:scale(1.06);opacity:1} }
          @keyframes waiting-ring  { 0%{transform:scale(.95);opacity:.3} 100%{transform:scale(1.18);opacity:0} }
        `}</style>

        {/* Animated hourglass icon */}
        <div className="relative flex items-center justify-center">
          <div className="absolute w-28 h-28 rounded-full border-2 border-amber-500/30"
            style={{ animation: 'waiting-ring 2s ease-out infinite' }} />
          <div className="absolute w-36 h-36 rounded-full border border-amber-500/15"
            style={{ animation: 'waiting-ring 2s ease-out infinite', animationDelay: '0.5s' }} />
          <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center shadow-[0_0_40px_rgba(245,158,11,.5)]"
            style={{ animation: 'waiting-pulse 2.5s ease-in-out infinite' }}>
            <i className="fas fa-hourglass-half text-3xl text-white" />
          </div>
        </div>

        {/* Message */}
        <div className="text-center max-w-md">
          <h2 className="text-2xl font-black text-white mb-3">You've answered all questions!</h2>
          <p className="text-slate-400 leading-relaxed">
            Waiting for the interview timer to finish. Please stay on this page — your camera, microphone, and proctoring remain active.
          </p>
        </div>

        {/* Live countdown pill */}
        <div className="flex flex-col items-center gap-2">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Time remaining</span>
          <div className={`text-4xl font-black font-mono px-8 py-4 rounded-2xl border-2 ${countdown < 60
            ? 'text-rose-400 border-rose-500/40 bg-rose-500/10 shadow-[0_0_30px_rgba(239,68,68,.2)]'
            : countdown < 300
              ? 'text-amber-400 border-amber-500/40 bg-amber-500/10 shadow-[0_0_30px_rgba(245,158,11,.2)]'
              : 'text-indigo-300 border-indigo-500/30 bg-indigo-500/10'
            }`}>
            {fmt(countdown)}
          </div>
        </div>

        {/* Info note */}
        <div className="flex items-center gap-2 text-xs text-slate-500 !bg-white/4 border border-white/8 rounded-xl px-5 py-3 max-w-sm text-center">
          <i className="fas fa-info-circle text-slate-400" />
          <span>The interview will submit automatically when the timer reaches zero.</span>
        </div>

        {/* Action Button: Proceed to Round 2 if available, otherwise display waiting state */}
        {hasSecondRound ? (
          <button
            type="button"
            onClick={() => transitionToNextRound()}
            className="px-8 py-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-sm shadow-xl shadow-indigo-600/30 hover:scale-105 transition-all flex items-center gap-2.5 cursor-pointer"
          >
            <i className={`fas ${isTechRound ? 'fa-code' : 'fa-chart-pie'}`} />
            <span>{isTechRound ? '🚀 Switch to Coding Round (Round 2) →' : '📊 Switch to Case Study (Round 2) →'}</span>
          </button>
        ) : (
          <button
            disabled
            onClick={(e) => { e.preventDefault(); return; }}
            className="px-8 py-3 rounded-2xl bg-slate-800 text-slate-600 border border-white/6 text-sm font-bold cursor-not-allowed flex items-center gap-2"
            title="Submission is locked until the timer reaches zero"
          >
            <i className="fas fa-lock" />
            Submit Locked — Timer Running
          </button>
        )}
      </div>

      {/* Hidden video for AI Proctoring — must stay visible for MediaPipe frame decoding */}
      {candidateVideoElement}

      {/* Proctoring model failure alert */}
      {proctoring?.modelsFailed && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] bg-rose-500/90 backdrop-blur-md text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3">
          <i className="fas fa-exclamation-triangle" />
          <span className="text-sm font-bold">⚠️ Proctoring AI models failed to load. Monitoring is temporarily disabled.</span>
        </div>
      )}
    </div>
  )

  if (round === 'done') return (
    <div className="min-h-screen bg-[#0a0f1e] flex flex-col items-center justify-center text-white px-6 text-center gap-8 py-10 overflow-y-auto">
      <style>{`@keyframes pop{0%{transform:scale(.5);opacity:0}80%{transform:scale(1.1)}100%{transform:scale(1);opacity:1}}`}</style>

      {!feedbackSuccess ? (
        <div className="max-w-xl w-full flex flex-col items-center gap-6">

          {/* ── Completion badge ── */}
          <div className="w-24 h-24 rounded-full bg-emerald-500/10 border-4 border-emerald-500 flex items-center justify-center shadow-[0_0_60px_rgba(16,185,129,0.4)]" style={{ animation: 'pop 0.6s ease forwards' }}>
            <i className="fas fa-check text-5xl text-emerald-400" />
          </div>
          <div>
            <h1 className="text-3xl font-black mb-2">Interview Complete! 🎉</h1>
            <p className="text-emerald-400 font-semibold text-sm mb-1">✅ All recordings and responses have been successfully saved and uploaded.</p>
            <p className="text-slate-400 max-w-md text-xs">Excellent work! You answered {answeredCount} question{answeredCount !== 1 ? 's' : ''} across all rounds. You may now safely exit or close this window.</p>
          </div>

          {/*  Exit button — the only action that is always enabled ── */}
          <button
            id="exit-interview-btn"
            onClick={() => {
              window.close();
              setTimeout(() => { window.location.href = 'https://www.google.com'; }, 300);
            }}
            className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold text-lg shadow-[0_4px_30px_rgba(16,185,129,0.4)] hover:shadow-[0_4px_50px_rgba(16,185,129,0.6)] hover:scale-[1.02] transition-all flex items-center justify-center gap-3"
          >
            <i className="fas fa-sign-out-alt" />
            Exit Interview
          </button>

          {/* ── Optional feedback (secondary) ── */}
          <div className="w-full !bg-[#0d1117] border border-white/10 rounded-2xl p-6 shadow-xl text-left">
            <h3 className="text-lg font-bold text-white mb-2">How was your experience? <span className="text-xs font-normal text-slate-500">(optional)</span></h3>
            <p className="text-sm text-slate-400 mb-4">Your feedback helps us improve the AI interview experience.</p>
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Tell us about your interview experience..."
              className="w-full !bg-[#161b22] border border-white/10 rounded-xl p-4 text-white text-sm min-h-[120px] focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all resize-none mb-4"
            />
            <button
              onClick={async () => {
                if (!feedback.trim()) return
                setIsSubmittingFeedback(true)
                try {
                  await candidateFetch(`${API_BASE_URL}/submit-feedback/${linkId}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ feedback_text: feedback })
                  })
                  setFeedbackSuccess(true)
                } catch (e) {
                  console.error(e)
                } finally {
                  setIsSubmittingFeedback(false)
                }
              }}
              disabled={isSubmittingFeedback || !feedback.trim()}
              className="w-full py-3 bg-indigo-500 hover:bg-indigo-600 disabled:bg-slate-700 disabled:text-slate-400 rounded-xl font-bold text-sm transition-all"
            >
              {isSubmittingFeedback ? <RefreshCw className="inline animate-spin mr-2" size={16} /> : null}
              {isSubmittingFeedback ? 'Submitting...' : 'Submit Feedback'}
            </button>
          </div>
        </div>
      ) : (
        <div className="max-w-xl w-full flex flex-col items-center gap-6" style={{ animation: 'pop 0.6s ease forwards' }}>
          <div className="w-24 h-24 rounded-full bg-indigo-500/10 border-4 border-indigo-500 flex items-center justify-center shadow-[0_0_60px_rgba(99,102,241,0.4)]">
            <i className="fas fa-heart text-4xl text-indigo-400" />
          </div>
          <div>
            <h1 className="text-3xl font-black mb-2">Thank You!</h1>
            <p className="text-slate-400 max-w-md">Your feedback has been recorded. You can now close this tab.</p>
          </div>
          {/* Exit button also visible after feedback submission */}
          <button
            id="exit-interview-btn-post-feedback"
            onClick={() => {
              window.close();
              setTimeout(() => { window.location.href = 'https://www.google.com'; }, 300);
            }}
            className="px-8 py-3 rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 font-bold text-sm transition-all flex items-center gap-2"
          >
            <i className="fas fa-sign-out-alt" />
            Exit Interview
          </button>
        </div>
      )}
    </div>
  )

  // ── Pre-Interview Checks Screen ───────────────────────────────────────────
  if (round === 'pre_checks') return (
    <div className="min-h-screen bg-[#0a0f1e] flex flex-col items-center justify-center text-white px-6" style={{ fontFamily: "'Inter',sans-serif" }}>
      <div className="max-w-2xl w-full text-center space-y-8">
        <div className="flex flex-col items-center gap-4 mb-6">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center shadow-[0_0_40px_rgba(99,102,241,0.3)]">
            <i className="fas fa-shield-alt text-3xl text-white" />
          </div>
          <h1 className="text-3xl font-black">Pre-Interview Checklist</h1>
          <p className="text-slate-400">Before we begin, please review the rules and grant the required permissions.</p>
        </div>

        {/* Rules */}
        <div className="grid gap-3 text-left bg-white dark:bg-[#0d1117] border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-xl">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2 border-b border-slate-200 dark:border-white/10 pb-2">Interview Rules</h3>
          {[
            { i: 'fa-volume-mute', c: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-50 dark:bg-rose-500/10', t: 'Ensure you are in a quiet environment without background noise.' },
            { i: 'fa-window-close', c: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-50 dark:bg-amber-500/10', t: 'Do not close, refresh, or switch away from this tab.' },
            { i: 'fa-user-check', c: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-50 dark:bg-emerald-500/10', t: 'Your microphone, camera, and screen will be recorded.' },
          ].map((rule, idx) => (
            <div key={idx} className="flex items-center gap-4">
              <div className={`w-8 h-8 rounded-full ${rule.bg} flex items-center justify-center shrink-0`}>
                <i className={`fas ${rule.i} ${rule.c}`} />
              </div>
              <span className="text-slate-800 dark:text-slate-200 text-sm font-semibold">{rule.t}</span>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="space-y-4">
          <button onClick={() => setShowDeviceCheck(true)}
            className={`w-full py-4 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-3 ${permissionsGranted
              ? '!bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 cursor-default'
              : '!bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/20'
              }`}>
            <i className={`fas ${permissionsGranted ? 'fa-check-circle' : 'fa-lock-open'}`} />
            {permissionsGranted ? 'Hardware Checked & Permissions Granted' : 'Test Hardware & Grant Permissions'}
          </button>

          <button
            disabled={!permissionsGranted}
            onClick={() => setRound('intro')}
            className={`w-full py-4 rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-3 ${permissionsGranted
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-[0_4px_30px_rgba(16,185,129,0.4)] hover:shadow-[0_4px_50px_rgba(16,185,129,0.6)] hover:scale-[1.02]'
              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}>
            I Agree & Continue
            <i className="fas fa-arrow-right" />
          </button>
        </div>
      </div>

      {showDeviceCheck && (
        <DeviceCheckModal
          onSuccess={() => {
            if (document.documentElement.requestFullscreen) {
              document.documentElement.requestFullscreen().catch(() => { })
            }
            navigator.mediaDevices.getUserMedia({
              audio: true,
              video: { width: { ideal: 960, max: 960 }, height: { ideal: 540, max: 540 }, frameRate: { ideal: 15, max: 15 } }
            }).catch(() => navigator.mediaDevices.getUserMedia({ audio: true, video: true })).then(stream => {
              cameraStreamRef.current = stream;
              attachVoiceCameraRecovery(stream);
              setPermissionsGranted(true);
            }).catch(err => {
              alert("Permissions are required to proceed: " + err.message);
            });
            setShowDeviceCheck(false);
          }}
          onCancel={() => setShowDeviceCheck(false)}
        />
      )}
    </div>
  )

  // ── Voice Clone Setup Screen ──────────────────────────────────────────────
  if (round === 'voice_clone_setup') {
    const SAMPLE_SENTENCE = "The quick brown fox jumps over the lazy dog. Please record this sentence clearly so we can match your voice."

    const startVcRecording = async () => {
      setVcStep('recording')
      setVcError('')
      vcChunksRef.current = []
      try {
        let stream = cameraStreamRef.current
        if (!stream || stream.getAudioTracks().length === 0) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        }
        const mr = new MediaRecorder(stream, { mimeType: 'audio/webm' })
        vcMediaRecorderRef.current = mr
        mr.ondataavailable = (e) => { if (e.data.size > 0) vcChunksRef.current.push(e.data) }
        mr.onstop = async () => {
          if (stream !== cameraStreamRef.current) {
            stream.getTracks().forEach(t => t.stop())
          }
          setVcStep('uploading')
          try {
            const blob = new Blob(vcChunksRef.current, { type: 'audio/webm' })
            const fd = new FormData()
            fd.append('audio', blob, 'voice_sample.webm')
            fd.append('voice_name', `Candidate_${linkId}`)
            const resp = await candidateFetch(`${API_BASE_URL}/voice-clone-instant`, { method: 'POST', body: fd })
            const data = await resp.json()
            if (!resp.ok) throw new Error(data.detail || 'Cloning failed')
            setVoiceCloneId(data.voice_id)
            voiceCloneIdRef.current = data.voice_id
            setVcStep('done')
          } catch (err) {
            setVcError(err.message || 'Voice cloning failed. The interview will use the default AI voice.')
            setVcStep('error')
          }
        }
        mr.start()
        // Auto-stop after 10 seconds
        setTimeout(() => { if (mr.state === 'recording') mr.stop() }, 10000)
      } catch (err) {
        setVcError('Microphone access denied: ' + err.message)
        setVcStep('error')
      }
    }

    const stopVcRecording = () => {
      if (vcMediaRecorderRef.current?.state === 'recording') {
        vcMediaRecorderRef.current.stop()
      }
    }

    return (
      <div className="min-h-screen bg-[#0a0f1e] flex flex-col items-center justify-center text-white px-6" style={{ fontFamily: "'Inter',sans-serif" }}>
        <style>{`
          @keyframes vcPulse{0%,100%{box-shadow:0 0 0 0 rgba(139,92,246,.5)}70%{box-shadow:0 0 0 18px rgba(139,92,246,0)}}
          @keyframes vcWave{0%,100%{transform:scaleY(.4)}50%{transform:scaleY(1)}}
          .vc-bar{animation:vcWave 0.9s ease-in-out infinite;transform-origin:bottom;background:linear-gradient(to top,#7c3aed,#a78bfa);width:5px;border-radius:99px;height:32px;}
        `}</style>
        <div className="max-w-xl w-full text-center space-y-8">

          {/* Header */}
          <div className="flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-violet-600 to-indigo-500 flex items-center justify-center shadow-[0_0_40px_rgba(139,92,246,0.4)]">
              <i className="fas fa-waveform-lines text-2xl text-white" />
            </div>
            <h1 className="text-3xl font-black">Voice Cloning Setup</h1>
            <p className="text-slate-400 max-w-sm">Read the sentence below aloud. We'll clone your voice so the AI interviewer sounds just like you!</p>
          </div>

          {/* Sentence card */}
          <div className="!bg-[#0d1117] border border-violet-500/30 rounded-2xl p-6 shadow-xl">
            <p className="text-[0.7rem] font-bold uppercase tracking-widest text-violet-400 mb-3">Read this sentence clearly:</p>
            <p className="text-white text-lg font-semibold leading-relaxed italic">"{SAMPLE_SENTENCE}"</p>
          </div>

          {/* Status indicator */}
          {vcStep === 'recording' && (
            <div className="flex flex-col items-center gap-4">
              <div className="flex items-end gap-1 h-10">
                {Array.from({ length: 9 }).map((_, i) => (
                  <div key={i} className="vc-bar" style={{ animationDelay: `${i * 0.1}s` }} />
                ))}
              </div>
              <p className="text-violet-300 text-sm font-semibold animate-pulse">🔴 Recording... speak the sentence now</p>
              <button onClick={stopVcRecording} className="px-6 py-2.5 bg-rose-600 hover:bg-rose-700 rounded-lg font-bold text-sm transition-colors">
                <i className="fas fa-stop mr-2" />Stop Recording
              </button>
            </div>
          )}

          {vcStep === 'uploading' && (
            <div className="flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full border-4 border-violet-500/30 border-t-violet-500 animate-spin" />
              <p className="text-violet-300 text-sm">Cloning your voice with ElevenLabs AI...</p>
            </div>
          )}

          {vcStep === 'done' && (
            <div className="!bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-5 text-emerald-300">
              <i className="fas fa-check-circle text-3xl mb-2 block" />
              <p className="font-bold">Voice Cloned Successfully!</p>
              <p className="text-sm text-emerald-400/80 mt-1">The AI interviewer will now speak in your voice.</p>
            </div>
          )}

          {(vcStep === 'error') && (
            <div className="!bg-rose-500/10 border border-rose-500/30 rounded-2xl p-5 text-rose-300">
              <i className="fas fa-exclamation-triangle text-2xl mb-2 block" />
              <p className="text-sm">{vcError || 'An error occurred. Proceeding with default voice.'}</p>
            </div>
          )}

          {/* Action buttons */}
          <div className="space-y-3">
            {vcStep === 'idle' && (
              <button onClick={startVcRecording} className="w-full py-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-bold text-lg shadow-[0_4px_30px_rgba(139,92,246,0.4)] hover:shadow-[0_4px_50px_rgba(139,92,246,0.7)] hover:scale-[1.02] transition-all flex items-center justify-center gap-3">
                <i className="fas fa-microphone" />Start Recording (max 10s)
              </button>
            )}
            {(vcStep === 'done' || vcStep === 'error') && (
              <button onClick={() => setRound('intro')} className="w-full py-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold text-lg shadow-[0_4px_30px_rgba(16,185,129,0.4)] hover:scale-[1.02] transition-all flex items-center justify-center gap-3">
                Continue to Interview <i className="fas fa-arrow-right" />
              </button>
            )}
            {vcStep === 'idle' && (
              <button onClick={() => setRound('intro')} className="w-full py-3 rounded-xl !bg-white/5 border border-white/10 text-slate-400 hover:text-white text-sm font-medium transition-all">
                Skip voice cloning — use default AI voice
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  // ── Intro Screen ──────────────────────────────────────────────────────────
  if (round === 'intro') return (
    <div className="min-h-screen h-screen bg-[#0a0f1e] flex flex-col items-center justify-between text-white px-6 py-6 sm:py-8 overflow-y-auto" style={{ fontFamily: "'Inter',sans-serif" }}>
      <style>{`
        @keyframes pulse-ring{0%,100%{transform:scale(1);opacity:.5}50%{transform:scale(1.12);opacity:1}}
        @keyframes wave{0%{height:4px}100%{height:28px}}
      `}</style>
      <div className="max-w-xl w-full my-auto text-center space-y-4 sm:space-y-5">
        <div className="flex items-center justify-center gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg">
            <i className="fas fa-brain text-base text-white" />
          </div>
          <span className="text-xl font-black">HireIQ <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-purple-400 font-medium text-lg">Voice AI</span></span>
        </div>

        {/* Avatar */}
        <div className="relative flex items-center justify-center h-44 sm:h-48 my-1">
          <style>{`
            @keyframes vidRingSpeak { 0%,100%{transform:scale(1);opacity:.8} 50%{transform:scale(1.08);opacity:1} }
            @keyframes vidRingListen { 0%{transform:scale(1);opacity:.5} 100%{transform:scale(1.04);opacity:1} }
          `}</style>
          <VideoAvatar status="idle" size={170} />
        </div>

        <div>
          <h1 className="text-2xl sm:text-3xl font-black mb-2">Meet Zara, Your AI Interviewer</h1>
          <p className="text-slate-400 text-xs sm:text-sm leading-relaxed max-w-lg mx-auto">
            Hi, <span className="text-white font-semibold">{sessionDetail?.candidate_name}</span>! I'm Zara. We'll have a natural voice conversation across {
              interviewType === 'Technical' ? '2 rounds — Verbal Q&A + Coding' :
                interviewType === 'Non-Technical' ? '2 rounds — Verbal Q&A + Case Study' :
                  '1 round of Verbal Q&A'
            }. I'll ask follow-up questions to dig deeper into your answers.
          </p>
        </div>

        {/* Round badges */}
        <div className="flex flex-wrap gap-2 justify-center">
          <div className="flex items-center gap-2 px-3.5 py-1.5 bg-indigo-500/10 border border-indigo-500/20 rounded-full text-xs font-semibold text-indigo-300">
            <i className="fas fa-comments text-indigo-400" /> Verbal Q&A
          </div>
          {interviewType === 'Technical' && (
            <div className="flex items-center gap-2 px-3.5 py-1.5 bg-amber-500/10 border border-amber-500/20 rounded-full text-xs font-semibold text-amber-300">
              <i className="fas fa-code text-amber-400" /> Live Coding
            </div>
          )}
          {interviewType === 'Non-Technical' && (
            <div className="flex items-center gap-2 px-3.5 py-1.5 bg-violet-500/10 border border-violet-500/20 rounded-full text-xs font-semibold text-violet-300">
              <i className="fas fa-briefcase text-violet-400" /> Case Study
            </div>
          )}
        </div>

        {/* Tips */}
        <div className="grid gap-2 text-xs text-left max-w-lg mx-auto">
          {[
            { i: 'fa-volume-up', c: 'text-indigo-400', t: 'I speak each question aloud — listen before answering' },
            { i: 'fa-microphone', c: 'text-emerald-400', t: 'Just talk naturally — your mic captures everything' },
            { i: 'fa-comment-dots', c: 'text-violet-400', t: 'I\'ll ask follow-up questions based on your answers' },
            { i: 'fa-arrow-right', c: 'text-amber-400', t: 'After 3 seconds of silence, the interview auto-advances' },
          ].map((tip, idx) => (
            <div key={idx} className="flex items-center gap-3 rounded-xl px-4 py-2.5" style={{ backgroundColor: 'rgba(255, 255, 255, 0.04)', borderColor: 'rgba(255, 255, 255, 0.08)', borderWidth: 1 }}>
              <i className={`fas ${tip.i} ${tip.c} w-4 text-center text-sm`} />
              <span className="text-slate-300 font-medium">{tip.t}</span>
            </div>
          ))}
        </div>

        <button onClick={startInterview}
          className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-500 to-purple-600 text-white font-bold text-base shadow-[0_4px_30px_rgba(99,102,241,0.5)] hover:shadow-[0_4px_50px_rgba(99,102,241,0.8)] hover:scale-[1.01] transition-all flex items-center justify-center gap-2.5 cursor-pointer mt-2">
          <i className="fas fa-microphone-alt" /> Begin Interview with Zara
        </button>
      </div>
    </div>
  )

  // ── Verbal Round ─────────────────────────────────────────────────────
  const currentQ = questions[currentQIdx]
  const progress = questions.length ? ((currentQIdx) / questions.length) * 100 : 0

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#07091a] flex flex-col text-white" style={{ fontFamily: "'Inter',sans-serif" }}>
      <style>{`
        @keyframes wave{0%{height:4px;opacity:.5}100%{height:32px;opacity:1}}
        @keyframes glow-speak{0%,100%{box-shadow:0 0 40px rgba(99,102,241,.5),0 0 80px rgba(99,102,241,.2)}50%{box-shadow:0 0 80px rgba(99,102,241,.9),0 0 140px rgba(99,102,241,.4)}}
        @keyframes glow-listen{0%,100%{box-shadow:0 0 40px rgba(16,185,129,.4)}50%{box-shadow:0 0 80px rgba(16,185,129,.8)}}
        @keyframes spin-slow{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
      `}</style>

      {/*  Offline warning banner */}
      {!isOnline && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100000, background: '#b45309', color: '#fff', padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontSize: '14px', fontWeight: '600', boxShadow: '0 2px 8px rgba(0,0,0,0.4)' }}>
          <span>⚠️</span>
          <span>You are offline. Reconnecting... Your answers will be saved when connection is restored.</span>
        </div>
      )}



      {/* Header */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-white/6 bg-[#0a0f1e]/90 backdrop-blur sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center">
            <i className="fas fa-brain text-sm text-white" />
          </div>
          <span className="font-black tracking-tight">HireIQ <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-purple-400 font-medium">Voice AI</span></span>
          <span className="ml-2 text-xs font-semibold text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 rounded-full px-2.5 py-0.5 uppercase tracking-widest">
            <i className="fas fa-comments mr-1" />
            {hasSecondRound ? (isTechRound ? 'Round 1: Verbal (Coding Next)' : 'Round 1: Verbal (Case Study Next)') : 'Round 1: Verbal'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {hasSecondRound && (
            <button
              type="button"
              onClick={() => {
                Swal.fire({
                  title: isTechRound ? 'Switch to Coding Round?' : 'Switch to Case Study Round?',
                  text: isTechRound
                    ? 'Are you ready to finish the verbal round and proceed to the Coding Challenge (Round 2)?'
                    : 'Are you ready to finish the verbal round and proceed to the Case Study (Round 2)?',
                  icon: 'question',
                  showCancelButton: true,
                  confirmButtonColor: '#4f46e5',
                  cancelButtonColor: '#334155',
                  confirmButtonText: isTechRound ? 'Yes, Switch to Coding' : 'Yes, Switch to Case Study',
                  background: '#161c2d',
                  color: '#fff',
                }).then((r) => {
                  if (r.isConfirmed) transitionToNextRound()
                })
              }}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold text-white bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 shadow-md shadow-indigo-500/20 flex items-center gap-1.5 transition-all hover:scale-105 cursor-pointer"
            >
              <i className={`fas ${isTechRound ? 'fa-code' : 'fa-chart-pie'}`} />
              <span>{isTechRound ? 'Switch to Coding Round →' : 'Switch to Case Study →'}</span>
            </button>
          )}
          <div className={`text-sm font-mono font-bold px-4 py-1.5 rounded-full border ${countdown < 300 ? 'border-rose-500/50 text-rose-400 bg-rose-500/10' : 'border-indigo-500/30 text-indigo-300 bg-indigo-500/10'}`}>
            <i className="fas fa-clock mr-2" />{fmt(countdown)}
          </div>
          {warningsCount > 0 && (
            <div className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-400 text-xs font-bold" title={`${warningsCount} proctoring alert${warningsCount > 1 ? 's' : ''} detected`}>
              <i className="fas fa-exclamation-triangle text-[10px]" />{warningsCount}
            </div>
          )}
          <span className="text-sm text-slate-400 font-medium">Question <span className="text-white font-bold">{currentQIdx + 1}</span></span>
        </div>
      </header>

      {/* Progress */}
      <div className="h-1 bg-white/5"><div className="h-full bg-gradient-to-r from-indigo-500 to-purple-600 transition-all duration-700" style={{ width: `${progress}%` }} /></div>

      {/* Main: center avatar layout */}
      <div className="flex-1 flex flex-col items-center py-8 px-4 overflow-y-auto">

        {/* Question number badge */}
        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-2 shrink-0">
          Question {currentQIdx + 1}
        </div>

        <div className="flex-1" />

        {/* Center Avatar block */}
        <div className="flex flex-col items-center gap-6 my-4 shrink-0">
          {/* Ripple rings */}
          <div className="relative flex items-center justify-center">
            <style>{`
              @keyframes vidRingSpeak { 0%,100%{transform:scale(1);opacity:.8} 50%{transform:scale(1.1);opacity:1} }
              @keyframes vidRingListen { 0%{transform:scale(1);opacity:.5} 100%{transform:scale(1.05);opacity:1} }
            `}</style>
            <VideoAvatar status={aiStatus} size={200} />
          </div>

          {/* AI Status label */}
          <div className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${aiStatus === 'speaking' ? 'text-indigo-400' :
            aiStatus === 'listening' ? 'text-emerald-400' :
              aiStatus === 'thinking' ? 'text-amber-400' : 'text-slate-600'
            }`}>
            {aiStatus === 'speaking' && <><span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />Zara is Speaking</>}
            {aiStatus === 'listening' && <><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />Listening to you</>}
            {aiStatus === 'thinking' && <><span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />Thinking...</>}
            {aiStatus === 'idle' && 'Ready'}
          </div>

          {/* Typewriter Question Text */}
          <div className="max-w-2xl w-full text-center mt-4">
            <p className={`text-xl font-semibold text-white leading-snug ${isTyping ? 'cursor-blink' : ''}`}>
              {displayedQuestion || '\u00a0'}
            </p>
          </div>

          {/* User's live transcript — shows while listening AND after (so user can see what was captured) */}
          {(aiStatus === 'listening' || transcript || interimText) && (
            <div className="max-w-xl w-full mx-auto mt-2">
              <div className={`rounded-2xl border px-5 py-3 text-center transition-all duration-300 ${aiStatus === 'listening'
                ? 'border-emerald-500/30 !bg-emerald-500/8'
                : 'border-white/10 !bg-white/4'
                }`}>
                {(transcript || interimText)
                  ? <p className="text-emerald-300 text-sm leading-relaxed">
                    {transcript}
                    {interimText && (
                      <span className="text-emerald-400/60 italic"> {interimText}▌</span>
                    )}
                  </p>
                  : <p className="text-slate-600 text-sm italic flex items-center justify-center gap-2">
                    <i className="fas fa-microphone text-emerald-600" />
                    Listening — speak now...
                  </p>
                }
                {/* Listener waveform — only while actively listening */}
                {aiStatus === 'listening' && (
                  <div className="flex items-center justify-center gap-1.5 h-5 mt-2">
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => (
                      <div key={i} className="w-1 rounded-full bg-emerald-500/50"
                        style={{ height: 4, animation: `wave ${.25 + i * .06}s ease-in-out infinite alternate`, animationDelay: `${i * .04}s` }} />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex-1" />

        {/* Bottom controls */}
        <div className="w-full max-w-xl space-y-4 shrink-0 mt-6">
          <div className="flex gap-2">
            <button onClick={async () => {
              if (isTransitioningRef.current) return
              if (aiStatus === 'listening') {
                const fullAns = await finishListening()
                if (!fullAns.trim()) {
                  const t = VOICE_TRANSLATIONS[languageRef.current] || VOICE_TRANSLATIONS['English']
                  const hint = t.csNeedMore || 'Please speak your answer before submitting, or say skip.'
                  aiSay(hint, () => startListening(ans => handleAnswer(ans, currentQIdx, 0)))
                  return
                }
                handleAnswer(fullAns, currentQIdx, 0)
              } else {
                stopAudio()
                startListening(ans => handleAnswer(ans, currentQIdx, 0))
              }
            }} className={`flex-1 py-3.5 rounded-2xl text-sm font-bold transition-all flex items-center justify-center gap-2.5 ${aiStatus === 'listening'
              ? '!bg-rose-500/15 border border-rose-500/30 text-rose-400 shadow-[0_0_30px_rgba(239,68,68,.15)]'
              : '!bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-500/20'
              }`}>
              <i className={`fas ${aiStatus === 'listening' ? 'fa-stop-circle' : 'fa-microphone'} text-base`} />
              {aiStatus === 'listening' ? 'Done Speaking' : 'Speak Answer'}
            </button>

            {hasSecondRound && (
              <button
                type="button"
                onClick={() => {
                  Swal.fire({
                    title: isTechRound ? 'Switch to Coding Round?' : 'Switch to Case Study Round?',
                    text: isTechRound
                      ? 'Are you ready to finish the verbal round and proceed to the Coding Challenge (Round 2)?'
                      : 'Are you ready to finish the verbal round and proceed to the Case Study (Round 2)?',
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonColor: '#4f46e5',
                    cancelButtonColor: '#334155',
                    confirmButtonText: isTechRound ? 'Yes, Switch to Coding' : 'Yes, Switch to Case Study',
                    background: '#161c2d',
                    color: '#fff',
                  }).then((r) => {
                    if (r.isConfirmed) transitionToNextRound()
                  })
                }}
                className="px-5 py-3.5 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white shadow-lg shadow-indigo-600/30 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
                title={isTechRound ? 'Switch to Coding Round' : 'Switch to Case Study'}
              >
                <i className={`fas ${isTechRound ? 'fa-code' : 'fa-chart-pie'}`} />
                <span>{isTechRound ? 'Switch to Coding' : 'Switch to Case Study'}</span>
              </button>
            )}

            <button
              onClick={handleFinishEarly}
              className="px-6 py-3.5 rounded-2xl text-xs font-bold transition-all uppercase tracking-widest bg-rose-500/10 text-rose-400 border border-rose-500/20 hover:bg-rose-500/20"
              title="Submit interview"
            >
              Submit
            </button>
          </div>

          {/* Progress dots — only show first 30 to avoid overflow */}
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            {questions.slice(0, 30).map((_, i) => (
              <div key={i} className={`rounded-full transition-all duration-300 ${i < currentQIdx ? 'w-2 h-2 bg-emerald-500' :
                i === currentQIdx ? 'w-3.5 h-3.5 bg-indigo-500 shadow-[0_0_10px_rgba(99,102,241,.8)]' :
                  'w-2 h-2 bg-white/10'
                }`} />
            ))}
            {questions.length > 30 && <span className="text-xs text-slate-500">+{questions.length - 30} more</span>}
          </div>
        </div>
      </div>
      {/* Hidden Video for AI Proctoring - MUST have valid dimensions for MediaPipe to work properly */}
      {candidateVideoElement}

      {/* Proctoring Model Failure Alert */}
      {proctoring?.modelsFailed && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] bg-rose-500/90 backdrop-blur-md text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 animate-in slide-in-from-top-4">
          <AlertCircle size={20} />
          <span className="text-sm font-bold">⚠️ Proctoring AI models failed to load. Monitoring is temporarily disabled.</span>
        </div>
      )}
    </div>
  )
}