import React, { useState, useEffect, useRef, useCallback } from 'react'
import { API_BASE_URL } from '../../../apiConfig'
import { connectLiveKitViewer } from '../../../utils/livekitSubscriber'
import Modal from '../../Modal'
import { useSelector } from 'react-redux'
import {
  Mic,
  MicOff,
  MonitorOff,
  Monitor,
  Camera,
  Activity,
  ShieldAlert,
  Code,
  MessageSquare,
  Briefcase,
  AlertTriangle,
  RefreshCw,
  Share2,
  Copy,
  CheckCircle2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react'

const VIOLATION_META = {
  tab_switch:          { label: 'Tab Switch',          color: 'text-rose-600',   bg: 'bg-rose-50   border-rose-200' },
  screenshot_shortcut: { label: 'Screenshot Attempt',  color: 'text-orange-600', bg: 'bg-orange-50 border-orange-200' },
  clipboard_attempt:   { label: 'Copy / Paste',        color: 'text-amber-600',  bg: 'bg-amber-50  border-amber-200' },
  print_attempt:       { label: 'Print Attempt',       color: 'text-amber-600',  bg: 'bg-amber-50  border-amber-200' },
  save_attempt:        { label: 'Save Page',           color: 'text-amber-600',  bg: 'bg-amber-50  border-amber-200' },
  devtools_open:       { label: 'DevTools Opened',     color: 'text-rose-600',   bg: 'bg-rose-50   border-rose-200' },
  devtools_attempt:    { label: 'DevTools Attempt',    color: 'text-rose-600',   bg: 'bg-rose-50   border-rose-200' },
  window_blur:         { label: 'App Switch',          color: 'text-orange-600', bg: 'bg-orange-50 border-orange-200' },
  multi_monitor:       { label: 'Multi-Monitor',       color: 'text-amber-600',  bg: 'bg-amber-50  border-amber-200' },
  no_face:             { label: 'No Face Detected',    color: 'text-rose-600',   bg: 'bg-rose-50   border-rose-200' },
  multi_person:        { label: 'Multiple Faces',      color: 'text-rose-600',   bg: 'bg-rose-50   border-rose-200' },
  phone:               { label: 'Phone Detected',      color: 'text-rose-600',   bg: 'bg-rose-50   border-rose-200' },
  eye_contact:         { label: 'Eye Contact Lost',    color: 'text-orange-600', bg: 'bg-orange-50 border-orange-200' },
  lip_sync:            { label: 'Lip-Sync Mismatch',   color: 'text-amber-600',  bg: 'bg-amber-50  border-amber-200' },
  noise_alert:         { label: 'Background Noise',    color: 'text-amber-600',  bg: 'bg-amber-50  border-amber-200' },
}

function violationMeta(type) {
  return VIOLATION_META[type] || { label: type, color: 'text-slate-600', bg: 'bg-slate-50 border-slate-200' }
}

function formatTs(ts) {
  if (!ts) return ''
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch {
    return ts
  }
}

export default function LiveMonitorStreamModal({ isOpen, onClose, session }) {
  const [status, setStatus] = useState('connecting')
  const [telemetry, setTelemetry] = useState(null)
  const [violations, setViolations] = useState([])
  const [retryCount, setRetryCount] = useState(0)
  const [viewMode, setViewMode] = useState('camera')
  const [streams, setStreams] = useState({ camera: null, screen: null, combined: null })
  const [trackAvailability, setTrackAvailability] = useState({ camera: false, screen: false })
  const [shareLink, setShareLink] = useState('')
  const [generatingLink, setGeneratingLink] = useState(false)
  const [copied, setCopied] = useState(false)
  const [apiSpectatorCount, setApiSpectatorCount] = useState(0)
  const [liveKitSpectatorCount, setLiveKitSpectatorCount] = useState(0)
  const [isCandidateNetworkDown, setIsCandidateNetworkDown] = useState(false)
  const [isMuted, setIsMuted] = useState(false)

  const videoRef = useRef(null)
  const viewerRef = useRef(null)
  const token = useSelector((state) => state.auth.token)

  const sessionId =
    typeof session === 'string'
      ? session
      : session?.link_id || session?.session_id || session?.id || session?._id || session?.interview_id

  const spectatorCount = Math.max(apiSpectatorCount, liveKitSpectatorCount)

  // ── Violations, Snapshot Fallback & Spectator Count Polling ─────────────────
  useEffect(() => {
    if (!isOpen || !sessionId || sessionId === 'undefined' || !token) return undefined

    const fetchViolations = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/interview/${sessionId}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const data = await res.json()
        const raw = data?.violations ?? data?.alerts ?? data?.proctoring_alerts ?? []
        if (Array.isArray(raw)) {
          setViolations(
            raw.map((v) => ({
              type: v.violation_type || v.type || v.alert_type || 'warning',
              details: v.details || v.message || (typeof v === 'string' ? v : ''),
              timestamp: v.timestamp || v.ts || '',
            })),
          )
        }
      } catch {
        /* non-fatal */
      }
    }

    const fetchSnapshotTelemetry = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/live-snapshot/${sessionId}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const snap = await res.json()
        setTelemetry((prev) => ({
          ...(prev || {}),
          audio_level: snap.audio_level ?? prev?.audio_level ?? 0,
          current_question: snap.current_question ?? prev?.current_question,
          total_questions: snap.total_questions ?? prev?.total_questions,
          proctoring_alerts: snap.proctoring_alerts ?? prev?.proctoring_alerts ?? 0,
          round_type: snap.round_type ?? prev?.round_type,
        }))
      } catch {
        /* non-fatal */
      }
    }

    const fetchSpectatorCount = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/interview/${sessionId}/spectator-count`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (res.ok) {
          const data = await res.json()
          setApiSpectatorCount(data.spectator_count || 0)
        }
      } catch {
        /* non-fatal */
      }
    }

    fetchViolations()
    fetchSnapshotTelemetry()
    fetchSpectatorCount()
    const violationsPoll = setInterval(fetchViolations, 15000)
    const snapshotPoll = setInterval(fetchSnapshotTelemetry, 6000)
    const spectatorPoll = setInterval(fetchSpectatorCount, 20000)

    return () => {
      clearInterval(violationsPoll)
      clearInterval(snapshotPoll)
      clearInterval(spectatorPoll)
      setViolations([])
      setApiSpectatorCount(0)
      setLiveKitSpectatorCount(0)
      setShareLink('')
      setCopied(false)
    }
  }, [isOpen, sessionId, token])

  const handleGenerateShareLink = async () => {
    try {
      setGeneratingLink(true)
      const res = await fetch(`${API_BASE_URL}/admin/interview/${sessionId}/spectator-token`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.detail || 'Failed to generate token')
      }
      const data = await res.json()
      const spectatorUrl = `${window.location.origin}/spectate/${sessionId}#token=${encodeURIComponent(data.token)}`
      setShareLink(spectatorUrl)
    } catch (err) {
      console.error('Failed to generate spectator link', err)
      alert(err.message || 'Failed to generate spectator link')
    } finally {
      setGeneratingLink(false)
    }
  }

  const handleCopyLink = () => {
    if (!shareLink) return
    navigator.clipboard.writeText(shareLink)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  // ── LiveKit High-Tier Subscription (540p Camera or ScreenShare + Audio) ───
  useEffect(() => {
    if (!isOpen || !sessionId || sessionId === 'undefined' || !token) return undefined

    setStatus('connecting')
    setIsCandidateNetworkDown(false)
    setStreams({ camera: null, screen: null, combined: null })
    setTrackAvailability({ camera: false, screen: false })

    const disconnect = connectLiveKitViewer({
      linkId: sessionId,
      authToken: token,
      role: 'admin',
      tier: 'high',
      preferredView: 'camera',
      onStatusChange: (nextStatus) => setStatus(nextStatus),
      onTracksChange: ({ stream, cameraStream, screenStream, hasCamera, hasScreen }) => {
        setStreams({ camera: cameraStream, screen: screenStream, combined: stream })
        setTrackAvailability({ camera: hasCamera, screen: hasScreen })
      },
      onTelemetry: (data) => setTelemetry(data),
      onSpectatorCountChange: (count) => setLiveKitSpectatorCount(count),
      onNetworkIssueChange: (down) => setIsCandidateNetworkDown(Boolean(down)),
    })
    viewerRef.current = disconnect

    return () => {
      viewerRef.current = null
      disconnect()
      if (videoRef.current) videoRef.current.srcObject = null
      setStreams({ camera: null, screen: null, combined: null })
      setTrackAvailability({ camera: false, screen: false })
    }
  }, [isOpen, sessionId, token, retryCount])

  useEffect(() => {
    viewerRef.current?.setPreferredView?.(viewMode)
  }, [viewMode])

  const handleManualRetry = useCallback(() => {
    setStatus('connecting')
    setIsCandidateNetworkDown(false)
    setRetryCount((c) => c + 1)
  }, [])

  const activeStream =
    viewMode === 'screen' && streams.screen
      ? streams.screen
      : streams.camera || streams.combined

  useEffect(() => {
    const videoEl = videoRef.current
    if (!videoEl) return
    if (!activeStream) {
      videoEl.srcObject = null
      return
    }
    const currentSig = videoEl.srcObject?.getTracks?.()?.map((t) => t.id).sort().join('|') || ''
    const targetSig = activeStream.getTracks?.()?.map((t) => t.id).sort().join('|') || ''
    if (!videoEl.srcObject || currentSig !== targetSig) {
      videoEl.srcObject = activeStream
    }
    videoEl.muted = isMuted
    videoEl.play().catch(() => {
      // Browser autoplay policy may block unmuted playback if no user gesture occurred;
      // fall back to muted so live video keeps playing and let the admin click Unmute.
      if (!videoEl.muted) {
        videoEl.muted = true
        setIsMuted(true)
        videoEl.play().catch(() => {})
      }
    })
  }, [activeStream, isMuted])

  useEffect(() => {
    if (isOpen && session) {
      setViewMode('camera')
      setIsMuted(false)
    }
  }, [isOpen, session])

  useEffect(() => {
    if (viewMode === 'screen' && !trackAvailability.screen) {
      setViewMode('camera')
    }
  }, [viewMode, trackAvailability.screen])

  const getRoundIcon = (type) => {
    if (type === 'coding') return <Code size={16} />
    if (type === 'case_study') return <Briefcase size={16} />
    return <MessageSquare size={16} />
  }

  const hasCameraTrack = trackAvailability.camera
  const hasScreenTrack = trackAvailability.screen
  const remoteStream = activeStream

  const candidateName =
    typeof session === 'object' && session?.candidate_name ? session.candidate_name : 'Live Candidate'
  const candidateEmail =
    typeof session === 'object' && session?.candidate_email ? session.candidate_email : 'Active Stream'
  const displaySessionId =
    typeof session === 'object' && (session?.session_id || session?.link_id)
      ? session.session_id || session.link_id
      : typeof session === 'string'
        ? session
        : 'N/A'

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              status === 'streaming' ? 'bg-success animate-pulse' : 'bg-amber-500'
            }`}
          />
          Live Stream: <span className="font-bold">{candidateName}</span>
          {spectatorCount > 0 && (
            <span className="ml-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
              <Users size={12} />
              {spectatorCount} Spectator{spectatorCount !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      }
      subtitle={`Email: ${candidateEmail} | Session: ${displaySessionId}`}
      maxWidth="max-w-4xl"
    >
      <div className="flex flex-col gap-4 text-slate-800 bg-white">
        {/* Action bar: Refresh & Share Spectator Link */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleManualRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors shadow-sm"
            >
              <RefreshCw
                size={13}
                className={status === 'connecting' || status === 'negotiating' ? 'animate-spin' : ''}
              />
              Refresh Stream
            </button>
            <button
              type="button"
              onClick={() => setIsMuted((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors shadow-sm ${
                isMuted
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
              title={isMuted ? 'Unmute Candidate Audio' : 'Mute Candidate Audio'}
            >
              {isMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              {isMuted ? 'Unmute Audio' : 'Audio On'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {!shareLink ? (
              <button
                type="button"
                onClick={handleGenerateShareLink}
                disabled={generatingLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors shadow-sm disabled:opacity-50"
              >
                <Share2 size={13} />
                {generatingLink ? 'Generating...' : 'Share Spectator Link'}
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={shareLink}
                  className="text-xs text-slate-600 bg-white border border-slate-300 rounded px-2.5 py-1 w-56 truncate outline-none select-all"
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded border transition-colors shadow-sm ${
                    copied
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                  title="Copy Link"
                >
                  {copied ? (
                    <>
                      <CheckCircle2 size={13} className="text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy size={13} />
                      Copy
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Top Telemetry Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col justify-center">
            <span className="text-[0.65rem] font-bold text-slate-500 uppercase tracking-wider mb-1">Status</span>
            <div className="flex items-center gap-1.5 font-bold text-sm">
              {status === 'streaming' ? (
                <span className="text-emerald-600">LIVE (540p SFU)</span>
              ) : status === 'connecting' ? (
                <span className="text-amber-500">Connecting...</span>
              ) : status === 'waiting_tracks' ? (
                <span className="text-amber-500">Candidate Setup...</span>
              ) : (
                <span className="text-red-500 uppercase">{status}</span>
              )}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col justify-center">
            <span className="text-[0.65rem] font-bold text-black uppercase tracking-wider mb-1">Current Focus</span>
            <div className="flex items-center gap-1.5 font-bold text-sm text-black">
              {telemetry ? (
                <>
                  <span className="text-indigo-600">{getRoundIcon(telemetry.round_type)}</span>
                  Q{telemetry.current_question || 1}
                </>
              ) : (
                '--'
              )}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col justify-center">
            <span className="text-[0.65rem] font-bold text-slate-500 uppercase tracking-wider mb-1">Audio Level</span>
            <div className="flex items-center gap-2 font-bold text-sm text-slate-800">
              {telemetry?.audio_level > 5 ? (
                <Mic size={16} className="text-emerald-500" />
              ) : (
                <MicOff size={16} className="text-slate-400" />
              )}
              {telemetry && typeof telemetry.audio_level === 'number' ? Math.round(telemetry.audio_level) + '%' : '--'}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col justify-center">
            <span className="text-[0.65rem] font-bold text-slate-500 uppercase tracking-wider mb-1">
              Proctoring Alerts
            </span>
            <div className="flex items-center gap-1.5 font-bold text-sm">
              <ShieldAlert
                size={16}
                className={(telemetry?.proctoring_alerts || violations.length) > 0 ? 'text-rose-500' : 'text-emerald-500'}
              />
              <span
                className={(telemetry?.proctoring_alerts || violations.length) > 0 ? 'text-rose-600' : 'text-emerald-600'}
              >
                {Math.max(telemetry?.proctoring_alerts || 0, violations.length)} Alerts
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <div className="font-semibold text-slate-700 uppercase tracking-wide">Stream View</div>
            <div>{viewMode === 'camera' ? 'Candidate Camera' : 'Screen Share'}</div>
          </div>
          <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 overflow-hidden">
            <button
              type="button"
              onClick={() => setViewMode('screen')}
              disabled={!hasScreenTrack}
              className={`inline-flex items-center px-3 py-1 text-xs font-semibold transition ${
                viewMode === 'screen' ? 'bg-white text-slate-900' : 'text-slate-500 hover:bg-slate-100'
              } ${!hasScreenTrack ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <Monitor size={14} />
              <span className="ml-1">Screen</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('camera')}
              disabled={!hasCameraTrack}
              className={`inline-flex items-center px-3 py-1 text-xs font-semibold transition ${
                viewMode === 'camera' ? 'bg-white text-slate-900' : 'text-slate-500 hover:bg-slate-100'
              } ${!hasCameraTrack ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <Camera size={14} />
              <span className="ml-1">Camera</span>
            </button>
          </div>
        </div>

        {remoteStream && !hasCameraTrack && viewMode === 'camera' && (
          <div className="text-xs text-amber-600">
            Camera feed not detected. Showing available stream data where possible.
          </div>
        )}

        {!remoteStream && (
          <div className="text-xs text-slate-500">Waiting for the candidate stream to arrive...</div>
        )}

        {/* Video Player Area */}
        <div className="relative w-full aspect-video bg-black rounded-xl overflow-hidden border border-slate-200 shadow-inner flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={isMuted}
            controls
            className={`w-full h-full object-contain ${remoteStream ? 'opacity-100' : 'opacity-0'}`}
          />

          {isCandidateNetworkDown && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 p-4 text-center z-20">
              <div className="w-8 h-8 mb-2 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
              <span className="text-sm font-semibold text-amber-400">Network issue from candidate</span>
              <span className="mt-1 text-xs text-gray-400">Waiting for candidate connection to recover...</span>
            </div>
          )}

          {!remoteStream && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 bg-slate-900/90 z-10">
              {status === 'connecting' || status === 'negotiating' || status === 'waiting_tracks' ? (
                <div className="flex flex-col items-center gap-3">
                  <Activity size={40} className="animate-pulse text-indigo-500" />
                  <p className="text-sm font-semibold tracking-wide">
                    {status === 'connecting'
                      ? 'Connecting to LiveKit SFU Stream...'
                      : status === 'waiting_tracks'
                        ? 'Candidate device initializing (permissions/setup)...'
                        : 'Subscribing to candidate tracks...'}
                  </p>
                  <span className="text-xs text-slate-400 text-center max-w-sm">
                    {status === 'waiting_tracks'
                      ? 'Stream will start automatically once camera check is completed by candidate.'
                      : 'Establishing low-latency media relay...'}
                  </span>
                  <button
                    onClick={handleManualRetry}
                    className="mt-2 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 transition-colors text-white text-xs font-bold rounded shadow-md"
                  >
                    Force Retry Connection
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <MonitorOff size={40} className="text-rose-500" />
                  <p className="text-sm font-semibold tracking-wide text-rose-400">
                    Stream Disconnected or Offline
                  </p>
                  <button
                    onClick={handleManualRetry}
                    className="mt-2 px-4 py-1.5 bg-rose-600 hover:bg-rose-500 transition-colors text-white text-xs font-bold rounded shadow-md flex items-center gap-2"
                  >
                    <RefreshCw size={13} /> Reconnect
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Live overlay */}
          {status === 'streaming' && telemetry && (
            <div className="absolute bottom-4 left-4 right-4 flex justify-between items-end pointer-events-none">
              <div className="!bg-slate-950/85 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/20 text-white flex items-center gap-2 pointer-events-auto shadow-lg">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span className="text-xs font-bold uppercase tracking-wider text-white">LIVE</span>
              </div>
              <div className="!bg-slate-950/85 backdrop-blur-md px-3 py-2 rounded-lg border border-white/20 text-white flex flex-col gap-1 pointer-events-auto max-w-[60%] shadow-lg">
                <span className="text-[0.65rem] text-slate-300 font-extrabold uppercase truncate tracking-wider">
                  {telemetry.round_type === 'coding' ? 'Coding Challenge' : 'Verbal Response'}
                </span>
                <span className="text-sm font-bold truncate text-white">
                  Q{telemetry.current_question || 1}: {telemetry.question_text || 'Interview Question'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Violations Feed */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className={violations.length > 0 ? 'text-rose-500' : 'text-slate-400'} />
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Security Events</span>
            </div>
            <span
              className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                violations.length === 0
                  ? 'bg-emerald-100 text-emerald-700'
                  : violations.length < 3
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-rose-100 text-rose-700'
              }`}
            >
              {violations.length} event{violations.length !== 1 ? 's' : ''}
            </span>
          </div>

          {violations.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-slate-400 font-medium">
              No security violations recorded yet. Updates every 15 s.
            </div>
          ) : (
            <ul className="max-h-48 overflow-y-auto divide-y divide-slate-100">
              {[...violations].reverse().map((v, i) => {
                const meta = violationMeta(v.type)
                return (
                  <li
                    key={i}
                    className={`flex items-start gap-3 px-4 py-2.5 text-xs ${meta.bg} border-l-2 ${meta.color.replace(
                      'text-',
                      'border-',
                    )}`}
                  >
                    <ShieldAlert size={13} className={`mt-0.5 shrink-0 ${meta.color}`} />
                    <div className="flex-1 min-w-0">
                      <span className={`font-bold ${meta.color}`}>{meta.label}</span>
                      {v.details && v.details !== v.type && (
                        <span className="ml-1.5 text-slate-500 truncate">{v.details}</span>
                      )}
                    </div>
                    {v.timestamp && (
                      <span className="text-slate-400 shrink-0 font-mono">{formatTs(v.timestamp)}</span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}
