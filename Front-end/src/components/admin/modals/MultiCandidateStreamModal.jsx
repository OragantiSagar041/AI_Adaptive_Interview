import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Mic,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useSelector } from 'react-redux'
import Modal from '../../Modal'
import { connectLiveKitViewer } from '../../../utils/livekitSubscriber'

function sessionLinkId(session) {
  return typeof session === 'string'
    ? session
    : session?.link_id || session?.session_id || session?.id || session?._id || session?.interview_id
}

function CandidateStreamCard({ session, token, onSelectCandidate }) {
  const [status, setStatus] = useState('connecting')
  const [stream, setStream] = useState(null)
  const [networkIssue, setNetworkIssue] = useState(false)
  const [telemetry, setTelemetry] = useState(null)
  const [retryTrigger, setRetryTrigger] = useState(0)

  const videoRef = useRef(null)

  const linkId = sessionLinkId(session)

  useEffect(() => {
    if (!linkId || !token) return undefined

    setStatus('connecting')
    setNetworkIssue(false)

    const disconnect = connectLiveKitViewer({
      linkId,
      authToken: token,
      role: 'admin',
      tier: 'low', // 360p/15fps camera-only simulcast layer
      onStatusChange: (nextStatus) => setStatus(nextStatus),
      onTracksChange: ({ cameraStream, stream: combined }) => {
        const nextStream = cameraStream || combined || null
        setStream(nextStream)
      },
      onTelemetry: (data) => setTelemetry(data),
      onNetworkIssueChange: (hasIssue) => setNetworkIssue(Boolean(hasIssue)),
    })

    return () => {
      disconnect()
      setStream(null)
    }
  }, [linkId, token, retryTrigger])

  useEffect(() => {
    if (videoRef.current && stream) {
      if (videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream
        videoRef.current.muted = true
        videoRef.current.play().catch(() => {})
      }
    } else if (videoRef.current && !stream) {
      videoRef.current.srcObject = null
    }
  }, [stream])

  const retry = (e) => {
    e.stopPropagation()
    setStatus('connecting')
    setNetworkIssue(false)
    setStream(null)
    setRetryTrigger((c) => c + 1)
  }

  const handleCardClick = () => {
    if (onSelectCandidate && session) {
      onSelectCandidate(session)
    }
  }

  const activeAlerts = telemetry?.proctoring_alerts ?? session?.proctoring_alerts ?? 0
  const audioLevel = telemetry?.audio_level ?? session?.audio_level ?? 0
  const roundType = telemetry?.round_type ?? session?.round_type ?? 'Interview'
  const currentQ = telemetry?.current_question ?? session?.current_question ?? '-'

  const statusBadge = () => {
    if (status === 'streaming' && !networkIssue) {
      return <span className="font-bold text-emerald-400 bg-emerald-500/20 px-1.5 py-0.5 rounded">LIVE</span>
    }
    if (status === 'waiting_tracks') {
      return <span className="font-bold text-sky-400 bg-sky-500/20 px-1.5 py-0.5 rounded">WAITING</span>
    }
    if (status === 'connecting') {
      return <span className="font-bold text-indigo-400 bg-indigo-500/20 px-1.5 py-0.5 rounded">CONNECTING</span>
    }
    return <span className="font-bold text-amber-400 bg-amber-500/20 px-1.5 py-0.5 rounded">ISSUE</span>
  }

  const placeholderText = () => {
    if (status === 'waiting_tracks') return 'Candidate camera initializing...'
    if (status === 'disconnected') return 'Connection lost (reconnecting...)'
    if (status === 'error') return 'Unable to connect to stream'
    return 'Connecting stream...'
  }

  return (
    <div
      onClick={handleCardClick}
      title="Click to inspect candidate in full 720p HD"
      className={`group relative overflow-hidden rounded-xl border bg-slate-900 aspect-video cursor-pointer transition-all duration-200 hover:border-indigo-500 hover:shadow-lg hover:shadow-indigo-500/20 hover:scale-[1.01] ${
        activeAlerts > 0 ? 'border-rose-500/80 ring-1 ring-rose-500/40' : 'border-slate-700/80'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`h-full w-full object-cover transition-opacity duration-300 ${networkIssue ? 'opacity-40 grayscale' : ''}`}
      />

      {/* Low-tier layer badge + Alert badge */}
      <div className="absolute left-2 top-2 z-10 flex items-center gap-1.5">
        <div className="flex items-center gap-1 rounded bg-black/60 backdrop-blur-sm px-1.5 py-0.5 text-[9px] font-medium text-slate-300 border border-white/10">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
          <span>180p · SFU</span>
        </div>
        {activeAlerts > 0 && (
          <div className="flex items-center gap-1 rounded bg-rose-600/90 backdrop-blur-sm px-1.5 py-0.5 text-[9px] font-bold text-white border border-rose-400/40">
            <ShieldAlert size={9} />
            <span>{activeAlerts}</span>
          </div>
        )}
      </div>

      {/* Hover prompt to escalate to 720p LiveMonitorStreamModal */}
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-indigo-950/60 opacity-0 group-hover:opacity-100 transition-opacity duration-200 backdrop-blur-[2px]">
        <div className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md">
          <Maximize2 size={13} />
          <span>Inspect in HD (540p)</span>
        </div>
        <span className="mt-1 text-[10px] text-indigo-200 font-medium">Camera / screen switch & live audio</span>
      </div>

      {!stream && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-400">
          <Activity size={24} className="animate-pulse text-indigo-400" />
          <span className="text-xs px-3 text-center">{placeholderText()}</span>
        </div>
      )}

      {networkIssue && status === 'streaming' && (
        <div className="absolute inset-0 z-15 flex flex-col items-center justify-center bg-black/75 p-3 text-center">
          <AlertTriangle size={22} className="mb-1 text-amber-400" />
          <span className="text-xs font-semibold text-amber-300">Network issue from candidate</span>
          <span className="mt-1 text-[10px] text-gray-400">Waiting for connection to recover...</span>
        </div>
      )}

      {/* Bottom candidate info bar */}
      <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2.5 py-2 text-white">
        <div className="min-w-0 pr-2">
          <div className="truncate text-xs font-semibold">{session?.candidate_name || 'Candidate'}</div>
          <div className="truncate text-[10px] text-slate-300">
            {roundType} · Q{currentQ}
          </div>
        </div>
        <div className="flex items-center gap-2 text-[10px] shrink-0">
          {statusBadge()}
          <span className="flex items-center gap-0.5 text-slate-300 bg-white/10 px-1.5 py-0.5 rounded">
            <Mic size={10} className={audioLevel > 5 ? 'text-emerald-400' : 'text-slate-400'} />
            {Math.round(audioLevel)}%
          </span>
        </div>
      </div>

      {(networkIssue || status === 'disconnected' || status === 'error') && (
        <button
          type="button"
          onClick={retry}
          title="Retry connection"
          className="absolute right-2 top-2 z-30 rounded bg-black/60 p-1 text-white hover:bg-black/80"
        >
          <RefreshCw size={13} />
        </button>
      )}
    </div>
  )
}

export default function MultiCandidateStreamModal({ isOpen, onClose, sessions = [], onSelectCandidate }) {
  const token = useSelector((state) => state.auth.token)
  const [searchQuery, setSearchQuery] = useState('')
  const [alertsFirst, setAlertsFirst] = useState(true)
  const [alertsOnly, setAlertsOnly] = useState(false)
  const [pageSize, setPageSize] = useState(8)
  const [currentPage, setCurrentPage] = useState(1)

  const onlineCandidates = useMemo(() => {
    const base = Array.isArray(sessions) ? sessions.filter((s) => s?.online) : []
    const q = searchQuery.trim().toLowerCase()

    let filtered = base.filter((s) => {
      if (alertsOnly && !(s.proctoring_alerts > 0 || s.phone_detected || s.multi_face || s.eye_contact_lost)) {
        return false
      }
      if (!q) return true
      return (
        (s.candidate_name || '').toLowerCase().includes(q) ||
        (s.candidate_email || '').toLowerCase().includes(q) ||
        (s.interview_title || '').toLowerCase().includes(q)
      )
    })

    if (alertsFirst) {
      filtered = [...filtered].sort((a, b) => {
        const scoreA =
          (a.proctoring_alerts || 0) * 10 +
          (a.phone_detected ? 50 : 0) +
          (a.multi_face ? 40 : 0) +
          (a.eye_contact_lost ? 10 : 0)
        const scoreB =
          (b.proctoring_alerts || 0) * 10 +
          (b.phone_detected ? 50 : 0) +
          (b.multi_face ? 40 : 0) +
          (b.eye_contact_lost ? 10 : 0)
        return scoreB - scoreA
      })
    }

    return filtered
  }, [sessions, searchQuery, alertsFirst, alertsOnly])

  const totalPages = Math.max(1, Math.ceil(onlineCandidates.length / pageSize))

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [currentPage, totalPages])

  useEffect(() => {
    if (!isOpen) {
      setCurrentPage(1)
      setSearchQuery('')
    }
  }, [isOpen])

  const paginatedCandidates = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return onlineCandidates.slice(start, start + pageSize)
  }, [onlineCandidates, currentPage, pageSize])

  const totalOnlineCount = useMemo(
    () => (Array.isArray(sessions) ? sessions.filter((s) => s?.online).length : 0),
    [sessions],
  )

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-pulse" />
          <span>Multi-Candidate Stream Monitor (LiveKit SFU Grid)</span>
        </div>
      }
      subtitle="Paginated 180p/360p simulcast grid supporting 100–500 live candidates. Click any tile for 540p view + audio."
      maxWidth="max-w-7xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div className="text-xs text-slate-500 flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-indigo-500" />
            <span>
              Showing {paginatedCandidates.length} of {onlineCandidates.length} matched ({totalOnlineCount} live total)
            </span>
          </div>

          <div className="flex items-center gap-2">
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5 mr-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span className="px-2 text-xs font-semibold text-slate-700">
                  Page {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-sm font-semibold text-white transition-colors"
            >
              Close Monitor
            </button>
          </div>
        </div>
      }
    >
      {/* Search, Alert Filters & Page Size Controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value)
              setCurrentPage(1)
            }}
            placeholder="Search candidate, email, or interview..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setAlertsFirst((v) => !v)
              setCurrentPage(1)
            }}
            className={`rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
              alertsFirst
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Alerts First
          </button>

          <button
            type="button"
            onClick={() => {
              setAlertsOnly((v) => !v)
              setCurrentPage(1)
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
              alertsOnly
                ? 'border-rose-300 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <ShieldAlert size={13} /> Flagged Only
          </button>

          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
            <span className="text-slate-500 font-medium">Per page:</span>
            {[4, 8, 12].map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => {
                  setPageSize(size)
                  setCurrentPage(1)
                }}
                className={`rounded px-2 py-0.5 font-bold transition-colors ${
                  pageSize === size ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-200'
                }`}
              >
                {size}
              </button>
            ))}
          </div>

          <span className="hidden sm:flex items-center gap-1.5 text-slate-500 ml-1">
            <Camera size={13} /> 180p/360p · 15 FPS
          </span>
        </div>
      </div>

      {paginatedCandidates.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center gap-2 text-sm text-slate-400">
          <Activity size={32} className="opacity-40" />
          <span>
            {totalOnlineCount === 0
              ? 'No online candidates available at this moment.'
              : 'No live candidates match your current filter.'}
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {paginatedCandidates.map((session) => (
            <CandidateStreamCard
              key={sessionLinkId(session)}
              session={session}
              token={token}
              onSelectCandidate={onSelectCandidate}
            />
          ))}
        </div>
      )}
    </Modal>
  )
}
