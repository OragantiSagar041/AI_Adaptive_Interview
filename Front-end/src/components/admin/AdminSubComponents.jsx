import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useDispatch, useSelector } from 'react-redux'
import { Search, X, Download, Trash2, Video, Eye, Calendar, PhoneCall, Phone, Play } from 'lucide-react'
import Swal from 'sweetalert2'
import Button from '../Button'
import Badge from '../Badge'
import { initiateAICall } from '../../store/slices/candidatesSlice'
import { formatDateTime, parseDateStringToUtc } from '../../utils/adminFormatters'

function formatAuditDateParts(value) {
  if (!value) return null
  const date = parseDateStringToUtc(value)
  if (!date || Number.isNaN(date.getTime())) return null
  return {
    date: date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata'
    }),
    time: date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata'
    })
  }
}

export function CandidateFilters({
  searchTerm,
  setSearchTerm,
  startDate,
  setStartDate,
  endDate,
  setEndDate,
  statusFilter,
  setStatusFilter,
  sortBy,
  setSortBy,
  handleExportExcel,
  selectedIds,
  handleBulkDelete,
  adminFilter,
  setAdminFilter,
  pipelineFilter,
  setPipelineFilter,
  positionFilter,
  setPositionFilter,
  allCandidates = [],
  adminsList = []
}) {
  const uniquePositions = [...new Set(allCandidates.map(c => c.interview_title).filter(Boolean))]
  const uniqueAdmins = [...new Set(allCandidates.map(c => c.created_by).filter(Boolean))]
  const adminUser = useSelector(state => state.auth?.adminUser)
  const isSuperAdminOrMaster = ['superadmin', 'super_admin', 'master'].includes(adminUser?.role?.toLowerCase())

  return (
    <div className="flex flex-nowrap items-end gap-3 w-full overflow-x-auto pb-3">
      <div className="flex flex-col gap-1 flex-shrink-0">
        <label className="text-[0.68rem] text-slate-500 font-bold uppercase">Search Candidate</label>
        <div className="relative flex items-center">
          <Search size={14} className="absolute left-3 text-slate-400" />
          <input
            type="text"
            className="bg-white border border-[#dbe4f0] text-[#0f172a] rounded-lg pr-3 py-1.5 text-xs outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/15 w-full sm:w-[150px]"
            style={{ padding: '0.5rem 0.75rem 0.5rem 2.25rem' }}
            placeholder="Name or Email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1 flex-shrink-0">
        <label className="text-[0.68rem] text-slate-500 font-bold uppercase">Date Range</label>
        <div className="flex items-center bg-white border border-[#dbe4f0] rounded-lg focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 transition-all overflow-hidden h-[36px]">
          <div className="relative flex items-center h-full">
            <input
              type="date"
              className="text-xs text-[#0f172a] outline-none bg-transparent h-full cursor-pointer w-[130px]"
              style={{ padding: '0 0.5rem' }}
              value={startDate}
              max={endDate || undefined}
              onChange={(e) => setStartDate(e.target.value)}
              title="From Date"
            />
          </div>
          <div className="w-px h-4 bg-slate-200 mx-1"></div>
          <div className="relative flex items-center h-full">
            <input
              type="date"
              className="text-xs text-[#0f172a] outline-none bg-transparent h-full cursor-pointer w-[130px]"
              style={{ padding: '0 0.5rem' }}
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              title="To Date"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1 flex-shrink-0">
        <label className="text-[0.68rem] text-slate-500 font-bold uppercase">Status</label>
        <select
          className="bg-white border border-[#dbe4f0] text-[#0f172a] rounded-lg px-3 py-1.5 text-xs outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/15 w-full sm:w-[130px] cursor-pointer"
          style={{ padding: '0.5rem 1.75rem 0.5rem 0.75rem' }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="pending">Pending</option>
          <option value="started">In Progress</option>
          <option value="expired">Not Attended</option>
        </select>
      </div>

      <div className="flex flex-col gap-1 flex-shrink-0">
        <label className="text-[0.68rem] text-slate-500 font-bold uppercase">Sort By</label>
        <select
          className="bg-white border border-[#dbe4f0] text-[#0f172a] rounded-lg px-3 py-1.5 text-xs outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/15 w-full sm:w-[110px] cursor-pointer"
          style={{ padding: '0.5rem 1.75rem 0.5rem 0.75rem' }}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="score">Top Score</option>
          <option value="date">Newest First</option>
          <option value="oldest">Earliest First</option>
        </select>
      </div>

      {pipelineFilter !== undefined && (
        <div className="flex flex-col gap-1 flex-shrink-0">
          <label className="text-[0.68rem] text-slate-500 font-bold uppercase">Pipeline</label>
          <select
            className="bg-white border border-[#dbe4f0] text-[#0f172a] rounded-lg px-3 py-1.5 text-xs outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/15 w-full sm:w-[130px] cursor-pointer"
            style={{ padding: '0.5rem 1.75rem 0.5rem 0.75rem' }}
            value={pipelineFilter}
            onChange={(e) => setPipelineFilter(e.target.value)}
          >
            <option value="all">All Pipelines</option>
            <option value="hireiq">HireIQ</option>
            <option value="ai_calling">AI Calling</option>
          </select>
        </div>
      )}

      {positionFilter !== undefined && (
        <div className="flex flex-col gap-1 flex-shrink-0">
          <label className="text-[0.68rem] text-slate-500 font-bold uppercase">Position</label>
          <select
            className="bg-white border border-[#dbe4f0] text-[#0f172a] rounded-lg px-3 py-1.5 text-xs outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/15 w-full sm:w-[150px] cursor-pointer"
            style={{ padding: '0.5rem 1.75rem 0.5rem 0.75rem' }}
            value={positionFilter}
            onChange={(e) => setPositionFilter(e.target.value)}
          >
            <option value="all">All Positions</option>
            {uniquePositions.map(pos => (
              <option key={pos} value={pos}>{pos}</option>
            ))}
          </select>
        </div>
      )}

      {isSuperAdminOrMaster && adminFilter !== undefined && adminFilter !== null && (
        <div className="flex flex-col gap-1 flex-shrink-0">
          <label className="text-[0.68rem] text-slate-500 font-bold uppercase">Admin</label>
          <select
            className="bg-white border border-[#dbe4f0] text-[#0f172a] rounded-lg px-3 py-1.5 text-xs outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/15 w-full sm:w-[130px] cursor-pointer"
            style={{ padding: '0.5rem 1.75rem 0.5rem 0.75rem' }}
            value={adminFilter}
            onChange={(e) => setAdminFilter(e.target.value)}
          >
            <option value="all">All Admins</option>
            {adminsList.map(adminObj => {
              const adminId = adminObj._id || adminObj.id || adminObj.admin_id;
              if (!adminId) return null;
              const displayName = adminObj.name || adminObj.username || adminId.slice(0, 8);
              return (
                <option key={adminId} value={adminId}>{displayName}</option>
              )
            })}
          </select>
        </div>
      )}

      <div className="flex items-center gap-2 flex-shrink-0 mt-2 sm:mt-0">
        <Button
          onClick={() => {
            setSearchTerm('')
            setStartDate('')
            setEndDate('')
            setStatusFilter('all')
            setSortBy('score')
            if (setAdminFilter) setAdminFilter('all')
            if (setPipelineFilter) setPipelineFilter('all')
            if (setPositionFilter) setPositionFilter('all')
          }}
          variant="ghost"
          className="flex-1 sm:flex-initial px-2.5 py-1.5 h-[36px] bg-rose-50 border border-rose-200 text-rose-600 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-400 hover:bg-rose-100/80 dark:hover:bg-rose-500/30 justify-center shadow-sm transition-colors"
          title="Clear Filters"
          icon={<X size={14} />}
        >
          Clear
        </Button>

        <Button
          onClick={handleExportExcel}
          variant="ghost"
          className="flex-1 sm:flex-initial px-2.5 py-1.5 h-[36px] bg-emerald-50 border border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-400 hover:bg-emerald-100/80 dark:hover:bg-emerald-500/30 justify-center shadow-sm transition-colors"
          title="Export to Excel"
          icon={<Download size={14} />}
        >
          Export
        </Button>

        <Button
          onClick={(selectedIds || []).length > 0 ? handleBulkDelete : undefined}
          variant="danger"
          disabled={(selectedIds || []).length === 0}
          className={`flex-1 sm:flex-initial px-2.5 py-1.5 h-[36px] justify-center ${(selectedIds || []).length === 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
          icon={<Trash2 size={14} />}
        >
          Delete {(selectedIds || []).length > 0 ? `(${(selectedIds || []).length})` : ''}
        </Button>
      </div>
    </div>
  )
}

export function CandidateTable({
  paginatedCandidates,
  selectedIds,
  setSelectedIds,
  getComputedStatus,
  handleOpenScorecard,
  handleDeleteSession,
  loadDashboardData,
  API_BASE_URL,
  totalPages,
  startIndex,
  endIndex,
  totalItems,
  currentPage,
  setCurrentPage
}) {
  const dispatch = useDispatch()
  const adminUser = useSelector(state => state.auth?.adminUser)
  const [rescheduleModal, setRescheduleModal] = useState({ isOpen: false, session: null, newStart: '', newEnd: '', isSubmitting: false })
  const [callModal, setCallModal] = useState({ isOpen: false, session: null, phone: '', isSubmitting: false })
  const [detailsPopover, setDetailsPopover] = useState(null)
  const popoverCloseTimerRef = useRef(null)

  const clearPopoverCloseTimer = () => {
    if (popoverCloseTimerRef.current) {
      clearTimeout(popoverCloseTimerRef.current)
      popoverCloseTimerRef.current = null
    }
  }

  const scheduleClosePopover = () => {
    clearPopoverCloseTimer()
    popoverCloseTimerRef.current = setTimeout(() => {
      setDetailsPopover(prev => (prev?.pinned ? prev : null))
    }, 150)
  }

  const openDetailsPopover = (session, targetEl, pinned = false) => {
    clearPopoverCloseTimer()
    if (!targetEl) return
    const rect = targetEl.getBoundingClientRect()
    const popoverWidth = 264
    const left = Math.max(12, Math.min(rect.right - popoverWidth, window.innerWidth - popoverWidth - 12))
    const placeAbove = rect.bottom + 240 > window.innerHeight && rect.top > 240
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8
    setDetailsPopover({ session, top, left, placeAbove, pinned })
  }

  useEffect(() => {
    if (!detailsPopover) return
    const handleDismiss = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return
      if (e.type === 'mousedown' && e.target.closest?.('[data-details-popover], [data-details-trigger]')) return
      setDetailsPopover(null)
    }
    const handleScroll = () => setDetailsPopover(null)
    document.addEventListener('mousedown', handleDismiss)
    document.addEventListener('keydown', handleDismiss)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('mousedown', handleDismiss)
      document.removeEventListener('keydown', handleDismiss)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [detailsPopover])

  useEffect(() => () => clearPopoverCloseTimer(), [])

  const handleCallClick = (session) => {
    setCallModal({
      isOpen: true,
      session,
      phone: session.candidate_phone || '',
      isSubmitting: false
    })
  }

  const handleConfirmCall = () => {
    if (callModal.phone) {
      setCallModal(prev => ({ ...prev, isSubmitting: true }))
      dispatch(initiateAICall({ sessionId: callModal.session.link_id || callModal.session.id, phoneNumber: callModal.phone }))
        .finally(() => {
          setCallModal({ isOpen: false, session: null, phone: '', isSubmitting: false })
        })
    }
  }

  const getCreatorName = (session) =>
    session?.created_by_name ||
    session?.admin_name ||
    (adminUser && (adminUser._id === session?.created_by || adminUser.id === session?.created_by)
      ? (adminUser.name || adminUser.username || '')
      : '')

  return (
    <>
      <div className="overflow-x-auto overflow-y-auto w-full max-h-[620px] relative">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
            <tr className="border-b border-[#e5edf7]">
              <th className="w-10 pl-6 py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider sticky top-0 z-10">
                <input
                  type="checkbox"
                  checked={paginatedCandidates.length > 0 && paginatedCandidates.every(c => selectedIds.includes(c.link_id || c.id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      const pageIds = paginatedCandidates.map(c => c.link_id || c.id)
                      setSelectedIds(Array.from(new Set([...selectedIds, ...pageIds])))
                    } else {
                      const pageIds = paginatedCandidates.map(c => c.link_id || c.id)
                      setSelectedIds(selectedIds.filter(id => !pageIds.includes(id)))
                    }
                  }}
                  className="cursor-pointer"
                />
              </th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider px-4">Candidate</th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider px-4">Date Created</th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider px-4 whitespace-nowrap">Created By</th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider px-4">Status</th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider px-4">Started At</th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider px-4">Details</th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider px-4">Score</th>
              <th className="py-3.5 bg-slate-50 text-slate-500 font-semibold uppercase text-[0.72rem] tracking-wider pr-6 text-right px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eef2f7]">
            {paginatedCandidates.length === 0 ? (
              <tr>
                <td colSpan="9" className="text-center py-10 text-slate-400 text-sm">No interview sessions found.</td>
              </tr>
            ) : (
              paginatedCandidates.map(c => {
                const computedStatus = getComputedStatus(c)
                const isSelected = selectedIds.includes(c.link_id || c.id)

                return (
                  <tr key={c.link_id || c.id} className="hover:bg-slate-50/50">
                    <td className="pl-6 py-3.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds([...selectedIds, c.link_id || c.id])
                          } else {
                            setSelectedIds(selectedIds.filter(id => id !== (c.link_id || c.id)))
                          }
                        }}
                        className="cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3.5 text-sm font-semibold text-slate-700">
                      <div className="flex items-center gap-1.5">
                        {c.candidate_id && <span className="text-[0.65rem] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded font-bold mr-1">{c.candidate_id}</span>}
                        {c.candidate_name}
                        {(c.has_video || c.recording_url || c.recording_path) && <Video size={14} className="text-primary" />}
                        {(c.decision === 'selected' || c.decision === 'hired' || c.status === 'qualified') && (
                          <span className="text-[0.65rem] bg-emerald-500 text-white px-1.5 py-0.5 rounded font-extrabold">SELECTED</span>
                        )}
                        {c.decision === 'rejected' && (
                          <span className="text-[0.65rem] bg-rose-500 text-white px-1.5 py-0.5 rounded font-extrabold">REJECTED</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-normal mt-0.5">
                        {c.candidate_email || 'No email'} &bull; {c.interview_title}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-sm text-slate-600">
                      {new Date(c.created_at).toLocaleString('en-IN', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                        timeZone: 'Asia/Kolkata'
                      })}
                    </td>
                    <td className="px-4 py-3.5 text-sm text-slate-600 font-medium whitespace-nowrap">
                      {getCreatorName(c) || '-'}
                    </td>
                    <td className="px-4 py-3.5 text-sm">
                      <Badge variant={computedStatus} text={computedStatus === 'expired' ? 'NOT ATTENDED' : computedStatus} />
                    </td>
                    <td className="px-4 py-3.5 text-sm text-slate-600">
                      {formatDateTime(c.started_at) || '-'}
                    </td>
                    <td className="px-4 py-3.5 text-sm">
                      <button
                        type="button"
                        data-details-trigger="true"
                        onMouseEnter={(e) => {
                          if (!detailsPopover?.pinned) {
                            openDetailsPopover(c, e.currentTarget, false)
                          }
                        }}
                        onMouseLeave={scheduleClosePopover}
                        onClick={(e) => {
                          e.stopPropagation()
                          const sameRow = (detailsPopover?.session?.link_id || detailsPopover?.session?.id) === (c.link_id || c.id)
                          if (detailsPopover?.pinned && sameRow) {
                            setDetailsPopover(null)
                          } else {
                            openDetailsPopover(c, e.currentTarget, true)
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-medium border border-slate-200/80 dark:border-slate-700 transition-colors cursor-pointer"
                      >
                        <Eye size={13} className="text-slate-500 dark:text-slate-400" />
                        View
                      </button>
                    </td>
                    <td className="px-4 py-3.5 text-sm">
                      {(() => {
                        const score = c.avg_score ?? c.score
                        return computedStatus === 'completed' && score != null ? (
                          <strong className={Number(score) >= 60 ? 'text-success' : 'text-rose-500'}>
                            {Number(score).toFixed(1)}/100
                          </strong>
                        ) : '-'
                      })()}
                    </td>
                    <td className="px-4 py-3.5 text-sm text-right pr-6">
                      <div className="inline-flex items-center gap-2">
                        {(c.interview_mode === 'recruiter_led' || String(c.interview_format || '').toLowerCase() === 'recruiter-led' || String(c.interview_format || '').toLowerCase() === 'recruiter_led') && computedStatus !== 'completed' && computedStatus !== 'expired' && (
                          <button
                            type="button"
                            onClick={() => {
                              const sid = c.link_id || c.id
                              const safeName = String(c.candidate_name || 'Candidate').replace(/[<>&"]/g, '')
                              Swal.fire({
                                title: 'Start Recruiter-Led Interview',
                                html: `
                                  <div style="text-align: left; font-size: 13px; color: #475569; line-height: 1.5; padding: 4px 0;">
                                    <p style="margin-bottom: 10px;">This session for <strong>${safeName}</strong> is configured as <strong>Recruiter-Led</strong>.</p>
                                    <p style="margin-bottom: 0;">How would you like to enter this interview?</p>
                                  </div>
                                `,
                                icon: 'question',
                                showCancelButton: true,
                                showDenyButton: true,
                                confirmButtonText: 'Conduct as Recruiter (Cockpit)',
                                denyButtonText: 'Preview as Candidate',
                                cancelButtonText: 'Cancel',
                                confirmButtonColor: '#059669',
                                denyButtonColor: '#4f46e5',
                                cancelButtonColor: '#94a3b8',
                              }).then((result) => {
                                if (result.isConfirmed) {
                                  window.open(`/interview/recruiter-copilot/${sid}`, '_blank', 'noopener,noreferrer')
                                } else if (result.isDenied) {
                                  window.open(`/interview?session_id=${sid}`, '_blank', 'noopener,noreferrer')
                                }
                              })
                            }}
                            className="px-2.5 py-1.5 bg-indigo-600 text-white text-xs font-bold rounded hover:bg-indigo-700 transition-colors flex items-center gap-1 cursor-pointer border-none shadow-xs"
                          >
                            <Play size={12} /> Start Interview
                          </button>
                        )}
                        {computedStatus === 'completed' && (
                          <button
                            onClick={() => handleOpenScorecard(c)}
                            className="px-2.5 py-1.5 bg-emerald-500 text-white text-xs font-bold rounded hover:bg-emerald-600 transition-colors flex items-center gap-1 cursor-pointer border-none"
                          >
                            <Eye size={12} /> View Results
                          </button>
                        )}
                        {computedStatus === 'started' && !(c.interview_mode === 'recruiter_led' || String(c.interview_format || '').toLowerCase() === 'recruiter-led' || String(c.interview_format || '').toLowerCase() === 'recruiter_led') && (
                          <button
                            onClick={() => handleOpenScorecard(c)}
                            className="px-2.5 py-1.5 bg-primary text-white text-xs font-bold rounded hover:bg-primary-hover transition-colors flex items-center gap-1 cursor-pointer border-none"
                          >
                            <Video size={12} /> Live Monitor
                          </button>
                        )}
                        {computedStatus === 'expired' && (
                          <button
                            onClick={() => {
                              const toLocalISO = (dateStr) => {
                                const d = dateStr ? new Date(dateStr) : new Date();
                                d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
                                return d.toISOString().slice(0, 16);
                              };
                              const start = c.scheduled_start || c.created_at;
                              const end = c.expires_at || new Date(Date.now() + 86400000).toISOString();
                              
                              setRescheduleModal({ 
                                isOpen: true, 
                                session: c, 
                                newStart: toLocalISO(start), 
                                newEnd: toLocalISO(end), 
                                isSubmitting: false 
                              })
                            }}
                            className="px-2.5 py-1.5 bg-primary text-white text-xs font-bold rounded hover:bg-primary-hover transition-colors cursor-pointer border-none"
                          >
                            Reschedule
                          </button>
                        )}
                        {(computedStatus === 'pending' || computedStatus === 'started') && (
                          <button
                            onClick={(e) => {
                              navigator.clipboard.writeText(`${window.location.origin}/interview?session_id=${c.link_id || c.id}`)
                              const btn = e.currentTarget
                              btn.innerText = "Copied!"
                              setTimeout(() => { btn.innerHTML = "Copy Link" }, 1500)
                            }}
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200/80 text-slate-600 border border-slate-200 text-xs font-bold rounded transition-colors cursor-pointer"
                          >
                            Copy Link
                          </button>
                        )}
                        {(computedStatus === 'pending' || computedStatus === 'started') && (
                          <button
                            onClick={() => handleCallClick(c)}
                            className="flex items-center justify-center w-[28px] h-[28px] bg-indigo-50 text-indigo-500 hover:bg-indigo-500 hover:text-white rounded border border-indigo-100 transition-colors cursor-pointer shadow-sm"
                            title="Call Candidate (AI)"
                          >
                            <PhoneCall size={14} />
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteSession(c.link_id || c.id)}
                          className="flex items-center justify-center w-[28px] h-[28px] bg-rose-50 text-rose-500 hover:bg-rose-500 hover:text-white rounded border border-rose-100 transition-colors cursor-pointer shadow-sm"
                          title="Delete Session"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {totalItems > 0 && (
        <div className="flex justify-between items-center px-6 py-4 border-t border-[#e5edf7]">
          <span className="text-xs text-slate-500">Showing {startIndex + 1}-{endIndex} of {totalItems} candidates</span>
          {totalPages > 1 && (
            <div className="flex gap-2">
            <Button
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              variant="secondary"
              className="px-3 py-1.5 text-xs h-[32px]"
            >
              Prev
            </Button>
            <Button
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
              variant="secondary"
              className="px-3 py-1.5 text-xs h-[32px]"
            >
              Next
            </Button>
          </div>
          )}
        </div>
      )}

      {rescheduleModal.isOpen && createPortal(
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center p-5 border-b border-slate-100">
              <h3 className="font-bold text-slate-800 flex items-center gap-2">
                <Calendar size={18} className="text-primary" />
                Reschedule Session
              </h3>
              <button onClick={() => setRescheduleModal(prev => ({ ...prev, isOpen: false }))} className="text-slate-400 hover:text-slate-600 bg-transparent border-none cursor-pointer">
                <X size={18} />
              </button>
            </div>
            
            <div className="p-6">
              <div className="mb-4">
                <p className="text-sm text-slate-600 mb-1">Candidate:</p>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-slate-800">{rescheduleModal.session?.candidate_name || 'Candidate'}</p>
                  {rescheduleModal.session && (
                    <span className="bg-slate-100 text-slate-500 px-2 py-0.5 rounded text-xs border border-slate-200 font-mono">
                      ID: {rescheduleModal.session.candidate_id || rescheduleModal.session.id}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">START DATE & TIME</label>
                  <div className="relative">
                    <input 
                      type="datetime-local" 
                      value={rescheduleModal.newStart}
                      onChange={(e) => setRescheduleModal(prev => ({ ...prev, newStart: e.target.value }))}
                      className="w-full border border-slate-200 rounded-lg p-2.5 text-sm text-slate-800 outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">END DATE & TIME</label>
                  <div className="relative">
                    <input 
                      type="datetime-local" 
                      value={rescheduleModal.newEnd}
                      onChange={(e) => setRescheduleModal(prev => ({ ...prev, newEnd: e.target.value }))}
                      className="w-full border border-slate-200 rounded-lg p-2.5 text-sm text-slate-800 outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-500 flex items-start gap-3">
                <div className="mt-0.5 w-4 h-4 rounded-full bg-indigo-500 flex items-center justify-center text-white font-bold flex-shrink-0">i</div>
                <div>Leave dates empty for immediate access (24h default expiry). If configured, candidates can only access the assessment within the specified window.</div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button 
                onClick={() => setRescheduleModal(prev => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200 bg-slate-100 border-none cursor-pointer transition-colors"
                disabled={rescheduleModal.isSubmitting}
              >
                Cancel
              </button>
              <button 
                onClick={() => {
                  setRescheduleModal(prev => ({ ...prev, isSubmitting: true }))
                  const defaultStart = rescheduleModal.newStart ? new Date(rescheduleModal.newStart).getTime() : Date.now();
                  const body = new URLSearchParams({ 
                    new_expiry: rescheduleModal.newEnd ? new Date(rescheduleModal.newEnd).toISOString() : new Date(defaultStart + 86400000).toISOString()
                  });
                  if (rescheduleModal.newStart) {
                    body.append('new_start', new Date(rescheduleModal.newStart).toISOString());
                  }
                  
                  fetch(`${API_BASE_URL}/admin/sessions/${rescheduleModal.session?.link_id || rescheduleModal.session?.id}/reschedule`, {
                    method: 'POST',
                    headers: {
                      'Authorization': `Bearer ${localStorage.getItem('masterToken') || localStorage.getItem('adminToken') || localStorage.getItem('token')}`
                    },
                    body: body
                  }).then(res => {
                    if (res.ok) {
                      setRescheduleModal({ isOpen: false, session: null, newStart: '', newEnd: '', isSubmitting: false })
                      loadDashboardData();
                    } else {
                      res.json().then(data => {
                        alert(data.detail || "Failed to extend session.");
                        setRescheduleModal(prev => ({ ...prev, isSubmitting: false }))
                      }).catch(() => {
                        alert("Failed to extend session.");
                        setRescheduleModal(prev => ({ ...prev, isSubmitting: false }))
                      });
                    }
                  }).catch(err => {
                    alert("Network error: " + err.message);
                    setRescheduleModal(prev => ({ ...prev, isSubmitting: false }))
                  })
                }}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-primary hover:bg-primary-hover border-none cursor-pointer transition-colors"
                disabled={rescheduleModal.isSubmitting}
              >
                {rescheduleModal.isSubmitting ? 'Rescheduling...' : 'Confirm Reschedule'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* CALL MODAL */}
      {callModal.isOpen && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-slate-100 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-indigo-50 flex items-center justify-center">
                <Phone className="w-5 h-5 text-indigo-600" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-800">Initiate AI Call</h2>
                <p className="text-sm text-slate-500">
                  Call {callModal.session?.candidate_name || 'Candidate'}
                </p>
              </div>
            </div>
            
            <div className="p-6 bg-white space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Phone Number</label>
                <div className="relative">
                  <input 
                    type="text" 
                    value={callModal.phone}
                    onChange={(e) => setCallModal(prev => ({ ...prev, phone: e.target.value }))}
                    placeholder="+1234567890"
                    className="w-full border border-slate-200 rounded-lg p-2.5 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button 
                onClick={() => setCallModal(prev => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200 bg-slate-100 border-none cursor-pointer transition-colors"
                disabled={callModal.isSubmitting}
              >
                Cancel
              </button>
              <button 
                onClick={handleConfirmCall}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 border-none cursor-pointer transition-colors"
                disabled={callModal.isSubmitting || !callModal.phone}
              >
                {callModal.isSubmitting ? 'Calling...' : 'Start AI Call'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* DETAILS POPOVER */}
      {detailsPopover?.session && createPortal(
        (() => {
          const s = detailsPopover.session
          const createdParts = formatAuditDateParts(s.created_at)
          const startedParts = formatAuditDateParts(s.started_at)
          const completedParts = formatAuditDateParts(s.completed_at)
          const creatorName = getCreatorName(s)
          const decisionNorm = String(s.decision || '').toLowerCase().trim()
          const statusNorm = String(s.status || '').toLowerCase().trim()
          const isApproved =
            decisionNorm === 'selected' ||
            decisionNorm === 'hired' ||
            decisionNorm === 'approved' ||
            statusNorm === 'qualified'
          const isRejected = decisionNorm === 'rejected'

          let statusAuditRow
          let statusActionParts = null
          let statusDateLabel = ''
          let statusTimeLabel = ''

          if (isApproved) {
            const approvedBy =
              s.approved_by || s.decision_by_name || s.last_action_by_name || '-'
            statusAuditRow = { label: 'Approved By', value: approvedBy }
            statusActionParts = formatAuditDateParts(s.approved_at || s.decision_at)
            statusDateLabel = 'Approved Date'
            statusTimeLabel = 'Approved Time'
          } else if (isRejected) {
            const rejectedBy =
              s.rejected_by || s.decision_by_name || s.last_action_by_name || '-'
            statusAuditRow = { label: 'Rejected By', value: rejectedBy }
            statusActionParts = formatAuditDateParts(s.rejected_at || s.decision_at)
            statusDateLabel = 'Rejected Date'
            statusTimeLabel = 'Rejected Time'
          } else {
            const explicitPendingActor =
              decisionNorm === 'pending' || decisionNorm === 'reconsidered'
                ? (s.decision_by_name || s.last_action_by_name)
                : ''
            const pendingBy =
              s.pending_by ||
              s.assigned_reviewer_name ||
              s.assigned_recruiter_name ||
              explicitPendingActor ||
              '-'
            statusAuditRow = { label: 'Pending By', value: pendingBy }
          }

          const rows = [
            createdParts && { label: 'Created Date', value: createdParts.date },
            createdParts && { label: 'Created Time', value: createdParts.time },
            creatorName && { label: 'Created By', value: creatorName },
            startedParts && { label: 'Started Date', value: startedParts.date },
            startedParts && { label: 'Started Time', value: startedParts.time },
            completedParts && { label: 'Completed Date', value: completedParts.date },
            completedParts && { label: 'Completed Time', value: completedParts.time },
            statusAuditRow,
            statusActionParts && { label: statusDateLabel, value: statusActionParts.date },
            statusActionParts && { label: statusTimeLabel, value: statusActionParts.time },
          ].filter(Boolean)

          return (
            <div
              data-details-popover="true"
              onMouseEnter={clearPopoverCloseTimer}
              onMouseLeave={scheduleClosePopover}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: detailsPopover.top,
                left: detailsPopover.left,
                transform: detailsPopover.placeAbove ? 'translateY(-100%)' : 'none',
                zIndex: 9999,
              }}
              className="w-[264px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 shadow-xl p-3.5 text-xs"
            >
              {rows.length === 0 ? (
                <div className="text-slate-400 text-center py-1">No details available</div>
              ) : (
                <div className="space-y-1.5">
                  {rows.map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-3">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">{item.label}</span>
                      <span className="text-slate-800 dark:text-slate-100 font-semibold text-right truncate max-w-[140px]">
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })(),
        document.body
      )}
    </>
  )
}
