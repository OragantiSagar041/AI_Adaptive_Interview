import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Briefcase, Plus, MapPin, Clock, FileText, X, Target, Trash2, Pencil,
  Wallet, Users, LayoutGrid, LayoutList, ArrowRight, ChevronRight, Zap,
  Building2, BookOpen, CheckCircle2, Mail, Phone, ExternalLink, RefreshCw,
  ChevronDown, Copy, Calendar, Eye, Download, FileCheck, Check, Sparkles,
  User, UserCheck, History, ShieldCheck, Share2, Award, GitCompare, Power
} from 'lucide-react';
import Card from '../../components/Card';
import Button from '../../components/Button';
import JobApplicationModal from '../../components/JobApplicationModal';
import CandidateComparisonModal from '../../components/superadmin/CandidateComparisonModal';
import CandidateDetailsModal from '../../components/superadmin/CandidateDetailsModal';
import { evaluateCandidateMatch, formatCandidateId, deduplicateCandidatesForComparison } from '../../utils/candidateMatcher';
import { useSelector, useDispatch } from 'react-redux';
import { loadSuperAdminDashboard } from '../../store/slices/dashboardSlice';
import { getComputedStatus, formatRelativeTime } from '../../utils/adminFormatters';
import axios from 'axios';
import { API_BASE_URL } from '../../apiConfig';
import Swal from 'sweetalert2';

const AiJobPostModal = React.lazy(() => import('../../components/superadmin/AiJobPostModal'));
const WORK_MODE_STYLES = {
  Remote: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Hybrid: 'bg-blue-50 text-blue-700 border-blue-200',
  'On-site': 'bg-amber-50 text-amber-700 border-amber-200',
};

const GRADIENT_ACCENTS = [
  'from-indigo-500 via-purple-500 to-indigo-600',
  'from-teal-500 via-cyan-500 to-teal-600',
  'from-rose-500 via-pink-500 to-rose-600',
  'from-amber-500 via-orange-500 to-amber-600',
  'from-violet-500 via-purple-500 to-violet-600',
  'from-sky-500 via-blue-500 to-sky-600',
];

const isJobActive = (job) => (
  job?.is_active !== false &&
  job?.is_deactivated !== true &&
  String(job?.status || '').toLowerCase() !== 'inactive'
);

const JobStatusSwitch = ({ job, updating, onToggle, compact = false, showActionVerb = false }) => {
  const active = isJobActive(job);
  const label = showActionVerb
    ? (active ? 'Active · Deactivate' : 'Inactive · Activate')
    : (active ? 'Active' : 'Inactive');

  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      disabled={updating}
      onClick={(e) => onToggle(job, e)}
      title={active ? 'Click to deactivate job opening' : 'Click to activate job opening'}
      className={`inline-flex items-center gap-1.5 rounded-full font-bold border transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait ${
        compact ? 'px-2.5 py-1 text-[0.68rem]' : 'px-3 py-1.5 text-xs'
      } ${
        active
          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
          : 'bg-slate-100 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'
      }`}
    >
      {updating ? (
        <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
      ) : (
        <span className={`relative inline-flex items-center w-6 h-3.5 rounded-full transition-colors shrink-0 ${active ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'}`}>
          <span className={`inline-block w-2.5 h-2.5 rounded-full bg-white shadow-xs transition-transform ${active ? 'translate-x-3' : 'translate-x-0.5'}`} />
        </span>
      )}
      <span>{label}</span>
    </button>
  );
};

const formatPhoneNumber = (phone) => {
  if (!phone) return '';
  return phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
};

const parseSkills = (skills) => {
  if (!skills) return [];
  if (Array.isArray(skills)) return skills.map(s => String(s).trim()).filter(Boolean);
  if (typeof skills === 'string') return skills.split(',').map(s => s.trim()).filter(Boolean);
  return [String(skills).trim()].filter(Boolean);
};

// Extracts a clean, readable snippet from a structured job description
const getDescriptionSnippet = (description, maxLen = 150) => {
  if (!description) return '';
  // Try to extract just the Job Summary paragraph
  const summaryMatch = description.match(/Job Summary[\s\S]*?\n([\s\S]*?)(?:\n\n|\nKey Responsibilities|\nRequired Skills|\nRoles and Responsibilities|$)/i);
  let text = summaryMatch ? summaryMatch[1] : description;
  // Strip markdown bold/italic markers, bullet points, section headers
  text = text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[•\-*>]+\s*/gm, '')
    .replace(/^(Job Summary|Key Responsibilities|Required Skills|Roles and Responsibilities|Employment Details|About the Role)[:\s]*/gim, '')
    .replace(/\n+/g, ' ')
    .trim();
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
};

const JobCardSkills = ({ skills, jobId, expandedSkills, setExpandedSkills }) => {
  const allSkills = useMemo(() => parseSkills(skills), [skills]);
  const isExpanded = !!expandedSkills[jobId];
  const measureRef = React.useRef(null);
  const containerRef = React.useRef(null);

  // Initialize with up to 10 skills so cards display skills normally on first render
  const [maxFit, setMaxFit] = useState(() => Math.min(allSkills.length, 10));

  const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect;

  useIsomorphicLayoutEffect(() => {
    const measureEl = measureRef.current;
    if (!measureEl) return;

    const measure = () => {
      const badges = measureEl.querySelectorAll('[data-measure-badge]');
      if (!badges.length) return;

      const containerRect = measureEl.getBoundingClientRect();
      const containerWidth = containerRect.width;
      if (containerWidth <= 0) return;

      // 3 rows available display space (each row ~30-32px with gap).
      // Row 1 ~0px, Row 2 ~32px, Row 3 ~64px. Row 4 starts at >= 80px.
      const MAX_ROW_TOP = 72;
      let fit = badges.length;

      for (let i = 0; i < badges.length; i++) {
        const badgeTop = badges[i].getBoundingClientRect().top - containerRect.top;
        if (badgeTop > MAX_ROW_TOP) {
          fit = i;
          break;
        }
      }

      // If overflow occurs, ensure "+N" button fits on row 3 without wrapping to row 4
      if (fit < badges.length && fit > 0) {
        const lastBadge = badges[fit - 1];
        const lastBadgeRight = lastBadge.getBoundingClientRect().right - containerRect.left;
        if (containerWidth - lastBadgeRight < 48) {
          fit = Math.max(1, fit - 1);
        } 
      }

      setMaxFit(fit);
    };

    measure();

    let ro;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(() => measure());
      ro.observe(containerRef.current);
    }
    return () => {
      if (ro) ro.disconnect();
    };
  }, [allSkills]);

  const hasOverflow = !isExpanded && maxFit < allSkills.length;
  const hiddenCount = allSkills.length - maxFit;
  const displayedSkills = isExpanded ? allSkills : (hasOverflow ? allSkills.slice(0, maxFit) : allSkills);

  return (
    <div className="relative">
      {/* Hidden measurement container containing ALL skills to determine exact spatial fit */}
      <div
        ref={measureRef}
        aria-hidden="true"
        className="absolute top-0 left-0 right-0 invisible pointer-events-none flex flex-wrap gap-1.5"
      >
        {allSkills.map((skill, i) => (
          <span
            key={i}
            data-measure-badge="true"
            className="px-2.5 py-1 text-[0.68rem] font-bold rounded-lg border border-transparent whitespace-nowrap"
          >
            {skill}
          </span>
        ))}
      </div>

      {/* Visible skills display */}
      <div
        ref={containerRef}
        className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1 cursor-default"
        onClick={(e) => e.stopPropagation()}
      >
        {displayedSkills.map((skill, i) => (
          <span
            key={i}
            className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-[0.68rem] font-bold rounded-lg border border-indigo-100/60"
          >
            {skill}
          </span>
        ))}

        {hasOverflow && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpandedSkills((prev) => ({ ...prev, [jobId]: true }));
            }}
            className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-[0.68rem] font-bold rounded-lg border-0 cursor-pointer transition-colors shadow-xs"
            title={`Click to show ${hiddenCount} more skills`}
          >
            +{hiddenCount}
          </button>
        )}

        {isExpanded && allSkills.length > maxFit && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpandedSkills((prev) => ({ ...prev, [jobId]: false }));
            }}
            className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-[0.68rem] font-bold rounded-lg border-0 cursor-pointer transition-colors shadow-xs"
            title="Show less"
          >
            Show less
          </button>
        )}
      </div>
    </div>
  );
};

export default function SuperAdminJobsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  // Read the JWT token from Redux state — exactly how every other page does it.
  // Login stores it in Redux (auth.token) + sessionStorage('adminToken').
  // sessionStorage is never written, so reading from there always returns null.
  const token = useSelector((state) => state.auth.token);
  const adminUser = useSelector((state) => state.auth.adminUser);
  const candidates = useSelector((state) => state.candidates?.candidates || []);

  // Builds the Authorization header — memoized so identity is stable across renders
  // and does NOT cause useCallback/useEffect to re-fire on every render.
  const authHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : {}),
    [token]
  );

  useEffect(() => {
    if (candidates.length === 0) {
      dispatch(loadSuperAdminDashboard());
    }
  }, [dispatch, candidates.length]);

  const [selectedJobForCandidates, setSelectedJobForCandidates] = useState(null);
  const [selectedJobDetails, setSelectedJobDetails] = useState(null);
  const [selectedResumeApp, setSelectedResumeApp] = useState(null);
  const [viewMode, setViewMode] = useState('grid');
  const [jobsLoading, setJobsLoading] = useState(true);
  const [showSchedulePanel, setShowSchedulePanel] = useState(false);
  const [showAiJobModal, setShowAiJobModal] = useState(false);
  const [expandedSkills, setExpandedSkills] = useState({});

  // ── Application viewer state ──────────────────────────────────────────────
  const [applicationData, setApplicationData] = useState({
    open: false,
    job: null,
    list: [],
    loading: false,
  });

  // Candidate comparison & details state
  const [comparisonModalData, setComparisonModalData] = useState({
    isOpen: false,
    job: null,
    candidates: [],
  });
  const [comparisonLoadingJobId, setComparisonLoadingJobId] = useState(null);
  const [selectedCandidateForDetails, setSelectedCandidateForDetails] = useState(null);

  const handleOpenComparison = async (job) => {
    const jobId = job.job_id || job._id;
    setComparisonLoadingJobId(jobId);
    try {
      // 1. Fetch matching candidates pool from backend
      let candidatesList = [];
      try {
        const res = await fetch(`${API_BASE_URL}/api/jobs/${jobId}/matching-candidates`, {
          headers: { ...authHeaders },
        });
        if (res.ok) {
          const data = await res.json();
          candidatesList = data.candidates || [];
        }
      } catch (poolErr) {
        console.warn('Matching candidates endpoint error, attempting fallback:', poolErr);
      }

      // Fallback if matching-candidates returned empty or failed
      if (!candidatesList || candidatesList.length === 0) {
        try {
          const fbRes = await fetch(`${API_BASE_URL}/api/jobs/${jobId}/applications`, {
            headers: { ...authHeaders },
          });
          if (fbRes.ok) {
            const fbData = await fbRes.json();
            candidatesList = fbData.applications || [];
          }
        } catch (fbErr) {
          console.error('Fallback applications fetch error:', fbErr);
        }
      }

      if (!candidatesList || candidatesList.length === 0) {
        Swal.fire({
          title: 'No Candidates Found',
          text: 'No candidate profiles or resumes were found in the database. Upload or invite candidates to compare them.',
          icon: 'info',
          confirmButtonColor: '#4f46e5',
        });
        return;
      }

      // 2. Deduplicate candidates using normalized resume content fingerprints
      // Guarantees only unique resumes are compared and evaluated
      const uniqueCandidatesList = deduplicateCandidatesForComparison(candidatesList, job);

      // 3. Evaluate unique candidates against this specific job's criteria
      const evaluated = uniqueCandidatesList.map(cand => evaluateCandidateMatch(cand, job));

      // Filter candidates that have valid profile or resume text
      const validEvaluated = evaluated.filter(item => item.hasSufficientData);

      if (validEvaluated.length < 2) {
        if (validEvaluated.length === 1) {
          Swal.fire({
            title: 'At Least Two Candidates Needed',
            text: `Found 1 candidate (${validEvaluated[0].name || 'Candidate'}) matching this job. At least two candidate profiles with resume data are needed to perform a side-by-side comparison.`,
            icon: 'info',
            confirmButtonColor: '#4f46e5',
          });
        } else {
          Swal.fire({
            title: 'No Matching Candidates',
            text: 'None of the available candidates in the repository have resume or profile data matching this job description.',
            icon: 'info',
            confirmButtonColor: '#4f46e5',
          });
        }
        return;
      }

      // 3. Sort candidates by overallScore descending so highest matching resumes appear first
      validEvaluated.sort((a, b) => {
        const bScore = b.overallScore !== null ? b.overallScore : -1;
        const aScore = a.overallScore !== null ? a.overallScore : -1;
        if (bScore !== aScore) return bScore - aScore;
        return (a.name || '').localeCompare(b.name || '');
      });

      const sortedCandidates = validEvaluated.map(item => item.candidate);

      setComparisonModalData({
        isOpen: true,
        job: job,
        candidates: sortedCandidates,
      });
    } catch (err) {
      console.error('Error fetching candidates for comparison:', err);
      Swal.fire({
        title: 'Error',
        text: 'An error occurred while preparing candidates for comparison.',
        icon: 'error',
        confirmButtonColor: '#4f46e5',
      });
    } finally {
      setComparisonLoadingJobId(null);
    }
  };

  const openApplications = useCallback(async (job) => {
    setApplicationData({ open: true, job, list: [], loading: true });
    setSelectedCandidateForDetails(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/jobs/${job.job_id}/applications`, {
        headers: { ...authHeaders },
      });
      if (res.ok) {
        const data = await res.json();
        setApplicationData(prev => ({ ...prev, list: data.applications || [], loading: false }));
      } else {
        console.error('Failed to fetch applications:', res.status);
        setApplicationData(prev => ({ ...prev, loading: false }));
      }
    } catch (err) {
      console.error('Error fetching applications:', err);
      setApplicationData(prev => ({ ...prev, loading: false }));
    }
  }, [authHeaders]);

  const closeApplications = () => {
    setApplicationData({ open: false, job: null, list: [], loading: false });
    setSelectedCandidateForDetails(null);
  };

  const handleStatusChange = async (app, newStatus) => {
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/jobs/${app.job_id}/applications/${app._id}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ status: newStatus }),
        }
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const lastActionName = data.last_action_by_name || 'Admin';
        const lastActionRole = data.last_action_by_role || '';
        const lastActionAt = data.last_action_at || new Date().toISOString();

        const updatedAppMapper = (a) => {
          if (a._id !== app._id) return a;
          const newHistoryItem = {
            status: newStatus,
            action: `Status changed to ${newStatus}`,
            action_by_name: lastActionName,
            action_by_role: lastActionRole,
            timestamp: lastActionAt,
          };
          return {
            ...a,
            status: newStatus,
            last_action_by_name: lastActionName,
            last_action_by_role: lastActionRole,
            last_action_at: lastActionAt,
            action_history: [...(a.action_history || []), newHistoryItem],
          };
        };

        setApplicationData(prev => ({
          ...prev,
          list: prev.list.map(updatedAppMapper),
        }));

        setSelectedResumeApp(prev =>
          prev && prev._id === app._id ? updatedAppMapper(prev) : prev
        );

        Swal.fire({
          title: 'Status Updated',
          text: `Candidate marked as "${newStatus}" by ${lastActionName}`,
          icon: 'success',
          toast: true,
          position: 'top-end',
          showConfirmButton: false,
          timer: 2200,
        });
      }
    } catch (err) {
      console.error('Error updating status:', err);
    }
  };

  const handleScheduleInterview = async (app, jobOverride = null) => {
    const userFeatures = adminUser?.features || ['Create Interview'];
    if (!userFeatures.includes('Create Interview') && adminUser?.role !== 'super_admin' && adminUser?.role !== 'master') {
      Swal.fire({
        title: 'Feature Locked',
        text: 'Upgrade your plan to create interviews.',
        icon: 'info',
        showCancelButton: true,
        confirmButtonColor: '#6366f1',
        cancelButtonColor: '#94a3b8',
        confirmButtonText: '<i class="fas fa-crown mr-1 text-amber-300"></i> View Plans',
        cancelButtonText: 'Close'
      }).then((result) => {
        if (result.isConfirmed) {
          window.location.href = '/superadmin/subscription';
        }
      });
      return;
    }

    if (app.status !== 'Interview Scheduled') {
      try {
        await handleStatusChange(app, 'Interview Scheduled');
      } catch (e) {
        console.error("Failed to update status before scheduling:", e);
      }
    }
    const currentJob = jobOverride || comparisonModalData.job || applicationData.job;
    const isSuperAdmin = window.location.pathname.startsWith('/superadmin');
    const targetRoute = isSuperAdmin ? '/superadmin/create-interview' : '/admin/create-interview';
    navigate(targetRoute, {
      state: {
        fromJobApplication: true,
        candidateData: {
          name: app.name || '',
          email: app.candidate_email || app.email || '',
          phone: app.phone || '',
          resumeText: app.resume_text || '',
          resumeUrl: app.resume_url || '',
          resumeFilename: app.resume_filename || '',
          coverLetter: app.cover_letter || '',
          coverLetterUrl: app.cover_letter_url || '',
          jobDescription: currentJob?.description || '',
          jobTitle: currentJob?.title || '',
          jobSkills: currentJob?.skills || '',
          jobId: currentJob?.job_id || '',
          applicationId: app._id
        }
      }
    });
  };

  const [jobs, setJobs] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalJobs, setTotalJobs] = useState(0);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [jobCounts, setJobCounts] = useState({ all: 0, active: 0, inactive: 0 });
  const [statusUpdatingJobId, setStatusUpdatingJobId] = useState(null);
  const limit = 20;

  // ── Shared fetch helper — used on mount, after create, and after delete ────
  const fetchJobs = useCallback(async (page = currentPage, statusOverride = statusFilter) => {
    setJobsLoading(true);
    try {
      const statusParam = statusOverride && statusOverride !== 'all' ? `&status=${statusOverride}` : '';
      const res = await fetch(`${API_BASE_URL}/api/jobs?page=${page}&limit=${limit}${statusParam}`, {
        headers: { ...authHeaders }
      });
      if (res.ok) {
        const data = await res.json();
        const rawJobs = Array.isArray(data) ? data : (data.jobs || data.data || []);
        setJobs(rawJobs);
        if (data.counts) {
          setJobCounts({
            all: data.counts.all ?? rawJobs.length,
            active: data.counts.active ?? 0,
            inactive: data.counts.inactive ?? 0,
          });
        }
        if (data.pagination) {
          setTotalPages(data.pagination.total_pages || 1);
          setTotalJobs(data.pagination.total_jobs ?? rawJobs.length);
        } else {
          setTotalPages(1);
          setTotalJobs(rawJobs.length);
        }
      } else {
        console.error('Failed to fetch jobs:', res.status);
      }
    } catch (err) {
      console.error('Error fetching jobs:', err);
    } finally {
      setJobsLoading(false);
    }
    // authHeaders is stable (memoized), currentPage is not needed here because
    // the caller always passes the page explicitly — keep deps minimal.
  }, [authHeaders, statusFilter]);

  // ── Fetch jobs from backend on mount / page change ────────────────────────
  // Only re-run when currentPage changes; fetchJobs is stable unless the token changes.
  useEffect(() => {
    fetchJobs(currentPage);
  }, [currentPage, fetchJobs]);

  const [showModal, setShowModal] = useState(false);
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  const [formData, setFormData] = useState({
    title: '',
    experience: '',
    skills: '',
    description: '',
    workMode: 'Remote',
    bond: '',
    location: '',
    salary: ''
  });

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => {
      const updated = { ...prev, [name]: value };
      if (name === 'workMode' && value === 'On-site' && updated.location) {
        updated.location = updated.location.replace(/\s*\/\s*Remote/gi, '').trim();
      }
      return updated;
    });
  };

  const [jdParsing, setJdParsing] = useState(false);
  const handleParseJobFile = async (e) => {
    if (jdParsing) return;
    const file = e.target.files[0];
    if (!file) return;

    setJdParsing(true);
    const formDataObj = new FormData();
    formDataObj.append('file', file);
    formDataObj.append('source', 'jd');

    try {
      // Use the existing parse-resume endpoint since we reverted the other one
      const response = await axios.post(`${API_BASE_URL}/admin/parse-resume`, formDataObj, {
        headers: {
          'Content-Type': 'multipart/form-data',
          'Authorization': authHeaders.Authorization
        }
      });

      const { text, title, experience, skills, location, salary, bond, workMode, warning } = response.data;

      if (warning) {
        alert(warning);
      }

      setFormData(prev => ({
        ...prev,
        title: title || prev.title,
        experience: experience || prev.experience,
        skills: skills || prev.skills,
        location: location || prev.location,
        salary: salary || prev.salary,
        bond: bond || prev.bond,
        workMode: workMode || prev.workMode,
        description: text || prev.description
      }));
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.detail || err.message || "Error parsing job file");
    } finally {
      setJdParsing(false);
      e.target.value = null; // reset input
    }
  };

  const resetForm = () => {
    setFormData({
      title: '', experience: '', skills: '', description: '',
      workMode: 'Remote', bond: '', location: '', salary: ''
    });
    setEditingJobId(null);
    setShowModal(false);
  };

  // ── Create or update a job via backend ────────────────────────────────────
  const handleCreateJob = async (e) => {
    e.preventDefault();
    try {
      if (editingJobId) {
        // editingJobId holds the backend job_id string e.g. "JOB-ABCDEF"
        const res = await fetch(`${API_BASE_URL}/api/jobs/${editingJobId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(formData),
        });
        if (res.ok) {
          await fetchJobs(currentPage);
        } else {
          console.error('Failed to update job:', await res.text());
        }
      } else {
        const res = await fetch(`${API_BASE_URL}/api/jobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(formData),
        });
        if (res.ok) {
          // Refetch page 1 so total count and ordering are accurate
          if (statusFilter === 'inactive') {
            setStatusFilter('all');
          }
          setCurrentPage(1);
          await fetchJobs(1, statusFilter === 'inactive' ? 'all' : statusFilter);
        } else {
          console.error('Failed to create job:', await res.text());
        }
      }
    } catch (err) {
      console.error('Error saving job:', err);
    }
    resetForm();
  };

  const handleEditJob = (job) => {
    setFormData({
      title: job.title || '',
      experience: job.experience || '',
      skills: job.skills || '',
      description: job.description || '',
      workMode: job.workMode || 'Remote',
      bond: job.bond || '',
      location: (job.location || '').replace(/\s*\/\s*(?:Remote|Hybrid|On-site)/gi, '').trim() || job.location || '',
      salary: job.salary || '',
    });
    // Store the real MongoDB job_id for the PUT call
    setEditingJobId(job.job_id || job._id);
    setShowModal(true);
  };

  // ── Delete a job via backend ───────────────────────────────────────────────
  const removeJob = async (job_id) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/jobs/${job_id}`, {
        method: 'DELETE',
        headers: { ...authHeaders },
      });
      if (res.ok) {
        if (selectedJobDetails?.job_id === job_id || selectedJobDetails?._id === job_id) {
          setSelectedJobDetails(null);
        }
        // Refetch: if this was the last job on the page, go back one page
        const newPage = jobs.length === 1 && currentPage > 1 ? currentPage - 1 : currentPage;
        setCurrentPage(newPage);
        await fetchJobs(newPage);
      } else {
        console.error('Failed to delete job:', await res.text());
      }
    } catch (err) {
      console.error('Error deleting job:', err);
    }
  };

  const confirmDeleteJob = (job, e) => {
    if (e) e.stopPropagation();
    const jobId = job.job_id || job._id;
    Swal.fire({
      title: 'Delete Job Opening?',
      text: `Are you sure you want to delete "${job.title}"? This cannot be undone.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Yes, Delete',
      cancelButtonText: 'Cancel',
      customClass: {
        popup: 'rounded-3xl shadow-2xl',
        confirmButton: 'rounded-xl px-5 py-2.5 font-bold',
        cancelButton: 'rounded-xl px-5 py-2.5 font-bold'
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        await removeJob(jobId);
        Swal.fire({
          title: 'Deleted!',
          text: 'Job posting has been removed.',
          icon: 'success',
          timer: 1800,
          showConfirmButton: false,
        });
      }
    });
  };

  const handleStatusFilterChange = (nextStatus) => {
    if (nextStatus === statusFilter) return;
    setCurrentPage(1);
    setStatusFilter(nextStatus);
  };

  const handleToggleJobStatus = async (job, e) => {
    if (e) e.stopPropagation();
    const jobId = job.job_id || job._id;
    if (!jobId) return;

    const currentlyActive = isJobActive(job);
    const nextIsActive = !currentlyActive;

    const result = await Swal.fire({
      title: nextIsActive ? 'Activate Job Opening?' : 'Deactivate Job Opening?',
      text: nextIsActive
        ? `"${job.title}" will be marked Active and listed on your public job portal to accept applications.`
        : `"${job.title}" will be marked Inactive, hidden from your public job portal, and will stop accepting new applications.`,
      icon: nextIsActive ? 'question' : 'warning',
      showCancelButton: true,
      confirmButtonColor: nextIsActive ? '#10b981' : '#f59e0b',
      cancelButtonColor: '#64748b',
      confirmButtonText: nextIsActive ? 'Yes, Activate' : 'Yes, Deactivate',
      cancelButtonText: 'Cancel',
      customClass: {
        popup: 'rounded-3xl shadow-2xl',
        confirmButton: 'rounded-xl px-5 py-2.5 font-bold',
        cancelButton: 'rounded-xl px-5 py-2.5 font-bold'
      }
    });

    if (!result.isConfirmed) return;

    setStatusUpdatingJobId(jobId);
    try {
      const res = await fetch(`${API_BASE_URL}/api/jobs/${jobId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ is_active: nextIsActive }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Failed to update job status');
      }

      const data = await res.json();
      const updatedActive = Boolean(data.is_active);
      const updatedStatusLabel = data.job_status || (updatedActive ? 'Active' : 'Inactive');

      setSelectedJobDetails((prev) => {
        if (!prev || (prev.job_id || prev._id) !== jobId) return prev;
        return {
          ...prev,
          is_active: updatedActive,
          is_deactivated: !updatedActive,
          status: updatedStatusLabel,
        };
      });

      const removingFromFilteredList =
        (statusFilter === 'active' && !updatedActive) ||
        (statusFilter === 'inactive' && updatedActive);
      const targetPage = removingFromFilteredList && jobs.length === 1 && currentPage > 1
        ? currentPage - 1
        : currentPage;
      if (targetPage !== currentPage) {
        setCurrentPage(targetPage);
      }
      await fetchJobs(targetPage, statusFilter);

      Swal.fire({
        title: updatedActive ? 'Job Activated' : 'Job Deactivated',
        text: `"${job.title}" is now ${updatedStatusLabel}.`,
        icon: 'success',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 2200,
      });
    } catch (err) {
      console.error('Error toggling job status:', err);
      Swal.fire({
        title: 'Status Update Failed',
        text: err.message || 'Could not update the job status. Please try again.',
        icon: 'error',
      });
    } finally {
      setStatusUpdatingJobId(null);
    }
  };

  const handleCopyJobLink = (job, e) => {
    if (e) e.stopPropagation();
    const link = `${window.location.origin}/apply/${job.job_id || job._id}`;
    navigator.clipboard.writeText(link);
    const active = isJobActive(job);
    Swal.fire({
      title: 'Link Copied!',
      text: active
        ? 'Public job application link copied to clipboard.'
        : 'Link copied! Note: This job is currently Inactive and will not accept applications until activated.',
      icon: active ? 'success' : 'info',
      toast: true,
      position: 'top-end',
      showConfirmButton: false,
      timer: active ? 2000 : 3200,
    });
  };

  const handleApplyJob = (job) => {
    if (!isJobActive(job)) {
      Swal.fire({
        title: 'Job is Inactive',
        text: `"${job.title}" is currently deactivated. Activate it first to accept applications.`,
        icon: 'info',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 2600,
      });
      return;
    }
    setSelectedJobDetails(job);
  };

  return (
    <div className="superadmin-jobs-page w-full text-slate-900 dark:text-white">

      {/* ── Header ─────────────────────────────────────── */}
      <div className="bg-card border border-border dark:border-slate-700/80 rounded-3xl shadow-sm p-6 sm:p-8 mb-8 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-32 bg-indigo-500/5 pointer-events-none" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex gap-4 items-center">
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-white shadow-md border border-indigo-500/30 shrink-0" style={{ backgroundColor: '#4f46e5', color: '#ffffff' }}>
              <Briefcase size={30} strokeWidth={2.5} className="text-white" style={{ color: '#ffffff', stroke: '#ffffff' }} />
            </div>
            <div>
              <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                Jobs Management
              </h1>
              <p className="text-muted-foreground mt-0.5 text-sm font-semibold">
                {jobCounts.all || totalJobs} total posting{(jobCounts.all || totalJobs) !== 1 ? 's' : ''} · {jobCounts.active} active · {jobCounts.inactive} inactive
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* View Toggle */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-900/80 rounded-xl p-1 gap-1.5 border border-slate-300 dark:border-slate-600 shadow-xs">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Grid View"
                className={`p-2 rounded-lg transition-all cursor-pointer border ${viewMode === 'grid'
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 border-indigo-500/50 dark:border-indigo-400 shadow-xs'
                  : 'bg-transparent text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700/80 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                  }`}
              >
                <LayoutGrid size={18} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="List View"
                className={`p-2 rounded-lg transition-all cursor-pointer border ${viewMode === 'list'
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 border-indigo-500/50 dark:border-indigo-400 shadow-xs'
                  : 'bg-transparent text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700/80 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                  }`}
              >
                <LayoutList size={18} strokeWidth={2.2} />
              </button>
            </div>

            <button
              onClick={() => {
                const companyId = adminUser?.company_id || adminUser?.admin_id;
                if (!companyId) {
                  alert("Company ID not found.");
                  return;
                }
                const url = `${window.location.origin}/careers/${companyId}`;
                navigator.clipboard.writeText(url);
                alert(`Job portal link copied to clipboard:\n${url}`);
              }}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-secondary hover:bg-muted text-foreground font-bold text-sm cursor-pointer border border-border dark:border-slate-700 transition-all active:scale-95"
            >
              <Share2 size={18} />
              Share Job Portal
            </button>

            <button
              onClick={() => setShowAiJobModal(true)}
              className="flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-sm cursor-pointer border border-indigo-500/50 shadow-md shadow-indigo-500/20 transition-all hover:scale-[1.02] active:scale-95"
              title="Generate and post job openings using natural language AI"
            >
              <Sparkles size={18} className="text-amber-300 animate-pulse" />
              AI Job Description
            </button>

            <button
              onClick={() => { resetForm(); setShowModal(true); }}
              style={{ backgroundColor: '#4f46e5', color: '#ffffff' }}
              className="group flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-sm cursor-pointer border border-indigo-600 shadow-md hover:opacity-90 transition-all"
            >
              <Plus size={18} className="group-hover:rotate-90 transition-transform duration-200" />
              Create Job
            </button>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="relative z-10 mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center bg-slate-100 dark:bg-slate-900/80 rounded-2xl p-1 gap-1 border border-slate-200 dark:border-slate-700/80">
            {[
              { key: 'all', label: 'All Jobs', count: jobCounts.all, dotClass: 'bg-indigo-500' },
              { key: 'active', label: 'Active', count: jobCounts.active, dotClass: 'bg-emerald-500' },
              { key: 'inactive', label: 'Inactive', count: jobCounts.inactive, dotClass: 'bg-slate-400' },
            ].map((tab) => {
              const selected = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleStatusFilterChange(tab.key)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                    selected
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border-indigo-200 dark:border-indigo-500/50 shadow-xs'
                      : 'bg-transparent text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${tab.dotClass}`} />
                  <span>{tab.label}</span>
                  <span className={`px-1.5 py-0.5 rounded-md text-[0.65rem] font-extrabold ${
                    selected
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Deactivated jobs are hidden from the public Job Portal and do not accept new applications.
          </p>
        </div>
      </div>

      {/* ── Loading / Empty State ───────────────────────── */}
      {jobsLoading ? (
        <div className="flex items-center justify-center py-24">
          <div className="w-10 h-10 rounded-full border-4 border-indigo-200 border-t-indigo-600 animate-spin" />
        </div>
      ) : jobs.length === 0 ? (
        <div className="bg-white dark:bg-slate-800/60/80 backdrop-blur-xl border border-white/60 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] flex flex-col items-center justify-center py-24">
          <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-indigo-100 to-purple-100 flex items-center justify-center mb-6 shadow-inner">
            <Briefcase size={44} className="text-indigo-400" />
          </div>
          <h3 className="text-xl font-bold text-slate-700 dark:text-slate-200 mb-2">
            {statusFilter === 'active'
              ? 'No active job postings'
              : statusFilter === 'inactive'
                ? 'No inactive job postings'
                : 'No job postings yet'}
          </h3>
          <p className="text-slate-400 text-sm max-w-sm text-center mb-8 leading-relaxed">
            {statusFilter === 'all'
              ? "You haven't created any job openings. Click the button below to post your first role."
              : statusFilter === 'inactive'
                ? 'All of your current job openings are active. Deactivate a job from its card or list row whenever you pause hiring.'
                : 'None of your job openings are currently active. Reactivate an inactive job or create a new posting.'}
          </p>
          {statusFilter === 'all' ? (
            <button
              onClick={() => { resetForm(); setShowModal(true); }}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm border-none cursor-pointer shadow-lg shadow-indigo-500/25 transition-all hover:-translate-y-0.5"
            >
              <Plus size={18} /> Post First Job
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleStatusFilterChange('all')}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm border-none cursor-pointer shadow-lg shadow-indigo-500/25 transition-all hover:-translate-y-0.5"
            >
              View All Jobs
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (

        /* ── GRID VIEW ──────────────────────────────────── */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {jobs.map((job, idx) => {
            const jobActive = isJobActive(job);
            const jobKey = job.job_id || job._id;
            return (
            <div
              key={jobKey}
              className={`group relative bg-white dark:bg-slate-800/60 rounded-2xl border shadow-sm hover:shadow-2xl hover:shadow-indigo-100/60 transition-all duration-300 overflow-hidden flex flex-col cursor-pointer ${
                jobActive
                  ? 'border-slate-200 dark:border-slate-700/80'
                  : 'border-slate-300/80 dark:border-slate-700/50 opacity-80'
              }`}
              onClick={() => setSelectedJobDetails(job)}
            >
              {/* Accent gradient bar */}
              <div className={`h-1.5 w-full bg-gradient-to-r ${jobActive ? GRADIENT_ACCENTS[idx % GRADIENT_ACCENTS.length] : 'from-slate-400 via-slate-500 to-slate-400'}`} />

              <div className="p-5 sm:p-6 flex flex-col gap-4 flex-1">
                {/* Top row: title + action icons */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 overflow-hidden flex-1 min-w-0">
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center bg-gradient-to-br ${GRADIENT_ACCENTS[idx % GRADIENT_ACCENTS.length]} text-white shrink-0 shadow-md`}>
                      <Briefcase size={20} />
                    </div>
                    <div className="overflow-hidden flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-black text-slate-800 dark:text-slate-100 text-base leading-tight truncate" title={job.title}>{job.title}</h3>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider bg-slate-100 dark:bg-slate-800/50 px-1.5 py-0.5 rounded shrink-0">{job.custom_id || job.job_id || 'JOB'}</span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-xs text-slate-400 font-medium truncate">
                        <span className="flex items-center gap-1 shrink-0"><Building2 size={11} /> {(job.location || '').replace(/\s*\/\s*(?:Remote|Hybrid|On-site)/gi, '').trim() || job.location}</span>
                        <span>•</span>
                        <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400 font-semibold truncate" title={`Created by ${job.created_by_name || job.created_by || 'Admin'} (${job.created_by_role || 'Admin'})`}>
                          <User size={11} className="text-indigo-500 shrink-0" /> {job.created_by_name || job.created_by || 'Admin'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Top Action Icons - ALWAYS VISIBLE */}
                  <div className="flex items-center gap-1.5 shrink-0 ml-1">
                    <button
                      onClick={(e) => handleCopyJobLink(job, e)}
                      className="p-2 bg-slate-50 dark:bg-slate-900/50 hover:bg-indigo-50 text-slate-500 dark:text-slate-400 hover:text-indigo-600 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-indigo-200 cursor-pointer transition-all shadow-xs"
                      title="Copy Public Apply Link"
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleEditJob(job); }}
                      className="p-2 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-600 hover:text-white dark:hover:bg-indigo-600 dark:hover:text-white rounded-xl border border-indigo-200 dark:border-indigo-500/40 cursor-pointer transition-all shadow-xs"
                      title="Edit Job Details"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={(e) => confirmDeleteJob(job, e)}
                      className="p-2 bg-rose-50 dark:bg-rose-950/40 text-rose-500 dark:text-rose-400 hover:bg-rose-600 hover:text-white dark:hover:bg-rose-600 dark:hover:text-white rounded-xl border border-rose-200 dark:border-rose-500/40 cursor-pointer transition-all shadow-xs"
                      title="Delete Job Opening"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Work mode + status switch + posted time */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[0.68rem] font-bold border ${WORK_MODE_STYLES[job.workMode] || 'bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'}`}>
                      <Clock size={11} /> {job.workMode}
                    </span>
                    <JobStatusSwitch
                      job={job}
                      compact
                      updating={statusUpdatingJobId === jobKey}
                      onToggle={handleToggleJobStatus}
                    />
                  </div>
                  <span className="inline-flex items-center gap-1 text-[0.72rem] font-bold text-slate-500 dark:text-slate-400">
                    <Clock size={11} className="text-indigo-500" /> Posted {formatRelativeTime(job.created_at, job._id)}
                  </span>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2 flex-1">{getDescriptionSnippet(job.description)}</p>

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2.5 flex flex-col gap-0.5 border border-slate-100 dark:border-slate-800">
                    <span className="text-[0.62rem] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1"><Target size={9} /> Exp</span>
                    <span className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">{job.experience}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2.5 flex flex-col gap-0.5 border border-slate-100 dark:border-slate-800">
                    <span className="text-[0.62rem] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1"><Wallet size={9} /> Salary</span>
                    <span className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">{job.salary || '—'}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2.5 flex flex-col gap-0.5 border border-slate-100 dark:border-slate-800">
                    <span className="text-[0.62rem] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1"><BookOpen size={9} /> Bond</span>
                    <span className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">{job.bond || 'None'}</span>
                  </div>
                </div>

                {/* Certifications Badge — only shown when certifications are explicitly specified */}
                {((Array.isArray(job.certifications) && job.certifications.length > 0) || (typeof job.certifications === 'string' && job.certifications.trim())) && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-300 text-[0.68rem] font-bold">
                    <Award size={12} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Certification Required</span>
                  </div>
                )}

                {/* Skills */}
                <JobCardSkills
                  skills={job.skills}
                  jobId={job.job_id || job._id}
                  expandedSkills={expandedSkills}
                  setExpandedSkills={setExpandedSkills}
                />

                {/* Card Action Buttons (View Applications + Details/Apply + Candidate Comparison) */}
                <div className="mt-auto pt-2 flex flex-col gap-2">
                  <button
                    onClick={(e) => { e.stopPropagation(); openApplications(job); }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500 text-white font-bold text-sm border-none cursor-pointer shadow-md shadow-teal-500/20 transition-all hover:-translate-y-0.5 active:translate-y-0"
                  >
                    <Users size={16} /> View Applications <ArrowRight size={14} />
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={(e) => { e.stopPropagation(); setSelectedJobDetails(job); }}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700/60 cursor-pointer transition-colors"
                    >
                      <Eye size={13} /> Details
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleApplyJob(job); }}
                      disabled={!jobActive}
                      title={jobActive ? 'Apply / Preview' : 'Job is inactive — activate to accept applications'}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl font-semibold text-xs border transition-colors ${
                        jobActive
                          ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-100 cursor-pointer'
                          : 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 cursor-not-allowed opacity-75'
                      }`}
                    >
                      <Zap size={13} /> {jobActive ? 'Apply' : 'Closed'} {jobActive && <ExternalLink size={11} className="opacity-70" />}
                    </button>
                  </div>
                  {/* Candidate Comparison Button in the marked area below Details & Apply */}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleOpenComparison(job); }}
                    disabled={comparisonLoadingJobId === (job.job_id || job._id)}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-950/40 dark:to-purple-950/40 hover:from-indigo-100 hover:to-purple-100 dark:hover:from-indigo-900/60 dark:hover:to-purple-900/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs border border-indigo-200 dark:border-indigo-800 cursor-pointer transition-all hover:scale-[1.01] active:scale-98 shadow-xs"
                    title="Open candidate pipeline for this job"
                  >
                    {comparisonLoadingJobId === (job.job_id || job._id) ? (
                      <span className="w-3.5 h-3.5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <GitCompare size={14} className="text-indigo-600 dark:text-indigo-400" />
                    )}
                    <span>Candidate Pipeline</span>
                  </button>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      ) : (

        /* ── LIST VIEW ──────────────────────────────────── */
        <div className="bg-white dark:bg-slate-800/60/80 backdrop-blur-2xl border border-white/60 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden">
          <div className="overflow-x-auto p-4 sm:p-6 bg-slate-50 dark:bg-slate-900/50/30">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b-2 border-slate-200 dark:border-slate-700">
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider">Job Title</th>
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider">Location</th>
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider">Mode</th>
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider">Experience</th>
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider">Salary</th>
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider">Skills</th>
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider">Status</th>
                  <th className="p-4 text-[0.75rem] font-extrabold uppercase text-slate-400 tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job, idx) => {
                  const jobActive = isJobActive(job);
                  const jobKey = job.job_id || job._id;
                  return (
                  <tr
                    key={jobKey}
                    className={`hover:bg-indigo-50/30 transition-colors group cursor-pointer ${
                      jobActive ? '' : 'opacity-75 bg-slate-50/70 dark:bg-slate-900/30'
                    }`}
                    onClick={() => setSelectedJobDetails(job)}
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center bg-gradient-to-br ${jobActive ? GRADIENT_ACCENTS[idx % GRADIENT_ACCENTS.length] : 'from-slate-400 via-slate-500 to-slate-400'} text-white shrink-0 shadow-sm`}>
                          <Briefcase size={17} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-black text-slate-800 dark:text-slate-100 text-sm">{job.title}</p>
                            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider bg-slate-100 dark:bg-slate-800/50 px-1.5 py-0.5 rounded">{job.custom_id || job.job_id || 'JOB'}</span>
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <p className="text-xs text-slate-400 line-clamp-1 max-w-[180px]">{getDescriptionSnippet(job.description, 80)}</p>
                            <span className="text-[0.65rem] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1 bg-slate-100 dark:bg-slate-800/50/80 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700/60" title={`Created by ${job.created_by_name || job.created_by || 'Admin'}`}>
                              <User size={10} className="text-indigo-500" /> {job.created_by_name || job.created_by || 'Admin'}
                            </span>
                            <span className="text-[0.65rem] text-indigo-600 dark:text-indigo-400 font-bold flex items-center gap-1 bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 rounded border border-indigo-100 dark:border-indigo-800">
                              <Clock size={10} /> Posted {formatRelativeTime(job.created_at, job._id)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400 font-medium">
                        <MapPin size={13} className="text-indigo-400" /> {(job.location || '').replace(/\s*\/\s*(?:Remote|Hybrid|On-site)/gi, '').trim() || job.location}
                      </div>
                    </td>
                    <td className="p-4">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[0.7rem] font-bold border ${WORK_MODE_STYLES[job.workMode] || 'bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'}`}>
                        <Clock size={11} /> {job.workMode}
                      </span>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                        <Target size={13} className="text-amber-400" /> {job.experience}
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg w-fit">
                        <Wallet size={13} /> {job.salary || '—'}
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex flex-wrap gap-1">
                        {parseSkills(job.skills).slice(0, 2).map((s, i) => (
                          <span key={i} className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-[0.65rem] font-bold rounded-md border border-indigo-100/60">{s}</span>
                        ))}
                        {parseSkills(job.skills).length > 2 && (
                          <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 text-[0.65rem] font-bold rounded-md">+{parseSkills(job.skills).length - 2}</span>
                        )}
                      </div>
                    </td>
                    <td className="p-4">
                      <JobStatusSwitch
                        job={job}
                        compact
                        updating={statusUpdatingJobId === jobKey}
                        onToggle={handleToggleJobStatus}
                      />
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={(e) => { e.stopPropagation(); openApplications(job); }}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 text-teal-700 hover:bg-teal-600 hover:text-white rounded-xl border border-teal-200 font-bold text-xs cursor-pointer transition-all shadow-xs"
                          title="View Applications"
                        >
                          <Users size={14} />
                          <span>Applications</span>
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleOpenComparison(job); }}
                          disabled={comparisonLoadingJobId === jobKey}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-600 hover:text-white rounded-xl border border-indigo-200 font-bold text-xs cursor-pointer transition-all shadow-xs"
                          title="Candidate Pipeline"
                        >
                          {comparisonLoadingJobId === jobKey ? (
                            <span className="w-3.5 h-3.5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <GitCompare size={14} />
                          )}
                          <span>Pipeline</span>
                        </button>
                        <button
                          onClick={(e) => handleCopyJobLink(job, e)}
                          className="p-2 bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer transition-all shadow-xs"
                          title="Copy Public Apply Link"
                        >
                          <Copy size={14} />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditJob(job); }}
                          className="p-2 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-xl border border-indigo-100 cursor-pointer transition-all shadow-xs"
                          title="Edit Job"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={(e) => confirmDeleteJob(job, e)}
                          className="p-2 bg-rose-50 text-rose-500 hover:bg-rose-600 hover:text-white rounded-xl border border-rose-100 cursor-pointer transition-all shadow-xs"
                          title="Delete Job"
                        >
                          <Trash2 size={14} />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleApplyJob(job); }}
                          disabled={!jobActive}
                          className={`p-2 rounded-xl border transition-all shadow-xs ${
                            jobActive
                              ? 'bg-purple-50 text-purple-600 hover:bg-purple-600 hover:text-white border-purple-100 cursor-pointer'
                              : 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 border-slate-200 dark:border-slate-700 cursor-not-allowed opacity-70'
                          }`}
                          title={jobActive ? 'Apply / Preview' : 'Job is inactive'}
                        >
                          <Zap size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-6 bg-white dark:bg-slate-800/60/80 backdrop-blur-2xl border border-white/60 rounded-2xl shadow-[0_4px_20px_rgb(0,0,0,0.02)] p-4">
          <div className="text-sm font-semibold text-slate-500 dark:text-slate-400">
            Page <span className="text-indigo-600 font-bold">{currentPage}</span> of <span className="text-indigo-600 font-bold">{totalPages}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${currentPage === 1 ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 cursor-not-allowed' : 'bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-300 hover:text-indigo-600 cursor-pointer shadow-sm'}`}
            >
              Previous
            </button>
            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${currentPage === totalPages ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 cursor-not-allowed' : 'bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-300 hover:text-indigo-600 cursor-pointer shadow-sm'}`}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* ── Create / Edit Job Modal ─────────────────────── */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md z-50 flex items-center justify-center p-4 sm:p-6 pt-16 sm:pt-20">
          <div
            className="bg-white dark:bg-slate-800/60/95 backdrop-blur-xl rounded-[2rem] shadow-[0_20px_60px_rgba(0,0,0,0.15)] border border-white/60 w-full max-w-2xl max-h-[80vh] overflow-hidden flex flex-col relative my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="absolute top-0 left-0 w-full h-28 bg-gradient-to-b from-indigo-50/80 dark:from-indigo-950/40 to-transparent pointer-events-none rounded-t-[2rem]" />

            <div className="p-7 border-b border-indigo-100/50 dark:border-indigo-900/50 flex items-center justify-between relative z-10">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/20">
                  <Briefcase size={24} />
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-800 dark:text-slate-100 tracking-tight">{editingJobId ? 'Edit Job Posting' : 'Create New Job'}</h2>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">{editingJobId ? 'Update the job details below' : 'Fill in the details to post a new opening'}</p>
                </div>
              </div>
              <button
                onClick={resetForm}
                className="w-9 h-9 flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800/50 hover:bg-rose-100 text-slate-500 dark:text-slate-400 hover:text-rose-600 border-none cursor-pointer transition-colors"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>

            <div className="p-7 overflow-y-auto relative z-10">
              <form id="createJobForm" onSubmit={handleCreateJob} className="space-y-5">
                <div>
                  <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 ml-1">Job Title</label>
                  <input
                    type="text" name="title" required
                    value={formData.title} onChange={handleInputChange}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium placeholder:text-slate-400"
                    placeholder="e.g. Senior Frontend Developer"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 ml-1">Experience Required</label>
                    <input
                      type="text" name="experience" required
                      value={formData.experience} onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium placeholder:text-slate-400"
                      placeholder="e.g. 3-5 Years"
                    />
                  </div>
                  <div>
                    <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 ml-1">Work Mode</label>
                    <select
                      name="workMode" value={formData.workMode} onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium"
                    >
                      <option value="Remote">Remote</option>
                      <option value="Hybrid">Hybrid</option>
                      <option value="On-site">On-site</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div>
                    <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 ml-1">Location</label>
                    <input
                      type="text" name="location" required
                      value={formData.location} onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium placeholder:text-slate-400"
                      placeholder="e.g. San Francisco"
                    />
                  </div>
                  <div>
                    <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 ml-1">Salary (LPA)</label>
                    <input
                      type="text" name="salary"
                      value={formData.salary} onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium placeholder:text-slate-400"
                      placeholder="e.g. 15 LPA"
                    />
                  </div>
                  <div>
                    <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 ml-1">Bond / Contract</label>
                    <input
                      type="text" name="bond"
                      value={formData.bond} onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium placeholder:text-slate-400"
                      placeholder="e.g. 1 Year"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 ml-1">Skills (comma separated)</label>
                  <input
                    type="text" name="skills" required
                    value={formData.skills} onChange={handleInputChange}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium placeholder:text-slate-400"
                    placeholder="e.g. React, Node.js, AWS"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5 ml-1">
                    <label className="block text-[0.7rem] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Job Description</label>
                    <button
                      type="button"
                      onClick={() => document.getElementById('jdUploadInput').click()}
                      className="inline-flex items-center gap-1 text-[0.7rem] font-extrabold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg px-3 py-1 cursor-pointer transition-all"
                    >
                      <FileText className="w-3 h-3" /> Upload file
                    </button>
                    <input
                      type="file"
                      id="jdUploadInput"
                      accept=".pdf,.docx,.doc,.txt"
                      className="hidden"
                      onChange={handleParseJobFile}
                    />
                  </div>
                  {jdParsing && <span className="text-xs text-amber-500 font-semibold mt-1 mb-2 flex items-center gap-1"><RefreshCw className="w-3 h-3 animate-spin" /> Parsing Job Description...</span>}
                  <textarea
                    name="description" required
                    value={formData.description} onChange={handleInputChange}
                    rows="4"
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 focus:outline-none focus:bg-white dark:bg-slate-800/60 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 font-medium placeholder:text-slate-400 resize-none"
                    placeholder="Describe the role, responsibilities, and requirements..."
                  ></textarea>
                </div>
              </form>
            </div>

            <div className="p-7 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-4 relative z-10">
              <button
                onClick={resetForm}
                className="px-6 py-3 rounded-xl bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 text-slate-600 dark:text-slate-400 font-bold text-sm border-none cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit" form="createJobForm"
                className="flex items-center gap-2 px-8 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white font-bold text-sm border-none cursor-pointer shadow-lg shadow-indigo-500/30 transition-all hover:-translate-y-0.5 active:translate-y-0"
              >
                <CheckCircle2 size={16} />
                {editingJobId ? 'Save Changes' : 'Create Job'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Job Applications Modal ───────────────────────── */}
      {applicationData.open && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[100] flex items-center justify-center p-4 sm:p-6 pt-16 sm:pt-20" onClick={closeApplications}>
          <div
            className="bg-card border border-border rounded-[2rem] shadow-2xl w-full max-w-5xl max-h-[80vh] overflow-hidden flex flex-col z-10 my-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-8 py-6 border-b border-border flex items-center justify-between bg-card shrink-0">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-gradient-to-br from-teal-500 to-cyan-600 text-white shadow-lg shadow-teal-500/25">
                  <Users size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-black text-foreground tracking-tight">{applicationData.job?.title}</h2>
                    {!applicationData.loading && (
                      <span className="px-2.5 py-0.5 bg-teal-500/20 text-teal-300 text-xs font-bold rounded-full border border-teal-500/30">
                        {applicationData.list.length} applicant{applicationData.list.length !== 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 mt-1.5 text-xs text-muted-foreground font-medium flex-wrap">
                    <span className="flex items-center gap-1 text-muted-foreground font-semibold">
                      <Building2 size={13} className="text-teal-400" /> {applicationData.job?.location || 'Remote'}
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <User size={12} className="text-indigo-400" />
                      Created by: <strong className="text-indigo-600 dark:text-indigo-400 font-extrabold">{applicationData.job?.created_by_name || applicationData.job?.created_by || 'Admin'}</strong>
                      {applicationData.job?.created_by_role && (
                        <span className="text-[0.65rem] text-muted-foreground uppercase font-bold">({applicationData.job?.created_by_role})</span>
                      )}
                    </span>
                    {applicationData.job?.created_at && (
                      <span className="text-muted-foreground font-medium flex items-center gap-1">
                        <Calendar size={12} className="text-muted-foreground" /> Posted {new Date(applicationData.job.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {/* Interview Schedule button — shows candidates with Interview Scheduled status */}
                {!applicationData.loading && applicationData.list.some(a => a.status === 'Interview Scheduled') && (
                  <button
                    onClick={() => setShowSchedulePanel(v => !v)}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border font-bold text-sm cursor-pointer transition-all ${
                      showSchedulePanel
                        ? 'bg-violet-600 text-white border-violet-600 shadow-lg shadow-violet-500/30'
                        : 'bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-700 hover:bg-violet-100 dark:hover:bg-violet-900/40 hover:text-violet-800 dark:hover:text-violet-200'
                    }`}
                    title="View Interview Schedule"
                  >
                    <Calendar size={15} />
                    Interview Schedule
                    <span className={`ml-0.5 text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                      showSchedulePanel
                        ? 'bg-white/20 text-white'
                        : 'bg-violet-200/60 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300'
                    }`}>
                      {applicationData.list.filter(a => a.status === 'Interview Scheduled').length}
                    </span>
                  </button>
                )}
                <button
                  onClick={() => openApplications(applicationData.job)}
                  className="p-2.5 rounded-xl bg-secondary hover:bg-muted text-muted-foreground hover:text-foreground border border-border cursor-pointer transition-colors"
                  title="Refresh"
                >
                  <RefreshCw size={16} />
                </button>
                <button
                  onClick={closeApplications}
                  className="p-2.5 rounded-xl bg-secondary hover:bg-rose-500/20 text-muted-foreground hover:text-rose-400 border border-border cursor-pointer transition-colors"
                >
                  <X size={18} strokeWidth={2.5} />
                </button>
              </div>
            </div>

            {/* ── Interview Schedule Panel (slides in below header) ────────── */}
            {showSchedulePanel && (() => {
              const scheduled = applicationData.list.filter(a => a.status === 'Interview Scheduled');
              return (
                <div className="shrink-0 border-b border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/30 px-6 py-4 animate-fadeIn">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Calendar size={16} className="text-violet-600" />
                      <span className="text-sm font-black text-violet-700 dark:text-violet-300">
                        Upcoming Scheduled Interviews
                      </span>
                      <span className="px-2 py-0.5 bg-violet-600 text-white text-[10px] font-black rounded-full">
                        {scheduled.length}
                      </span>
                    </div>
                    <button
                      onClick={() => setShowSchedulePanel(false)}
                      className="text-violet-400 hover:text-violet-700 cursor-pointer bg-transparent border-none p-1 rounded"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {scheduled.map((app, idx) => (
                      <div
                        key={app._id || idx}
                        className="flex items-center justify-between bg-white dark:bg-slate-800/60 rounded-xl px-4 py-3 border border-violet-100 dark:border-violet-800 shadow-sm hover:shadow-md transition-shadow"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white font-black text-sm flex items-center justify-center shrink-0 shadow">
                            {(app.name || '?')[0].toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800 dark:text-slate-100 text-sm truncate">{app.name || '—'}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{app.candidate_email || app.email || '—'}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 ml-3">
                          {app.last_action_at && (
                            <span className="text-[10px] text-violet-600 dark:text-violet-300 font-semibold bg-violet-100 dark:bg-violet-900/40 px-2 py-1 rounded-lg">
                              {new Date(app.last_action_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                              {' '}
                              {new Date(app.last_action_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          )}
                          <button
                            onClick={() => handleScheduleInterview(app)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold rounded-lg cursor-pointer transition-colors shadow"
                          >
                            <Calendar size={12} /> Reschedule
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 bg-background">
              {applicationData.loading ? (
                <div className="flex items-center justify-center py-24">
                  <div className="w-10 h-10 rounded-full border-4 border-teal-200 border-t-teal-600 animate-spin" />
                </div>
              ) : applicationData.list.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-teal-100 to-cyan-100 flex items-center justify-center mb-5 shadow-inner">
                    <Users size={36} className="text-teal-400" />
                  </div>
                  <h3 className="text-lg font-black text-slate-700 dark:text-slate-200 mb-1">No applications yet</h3>
                  <p className="text-sm text-slate-400 max-w-xs leading-relaxed">
                    No one has applied for <span className="font-bold">{applicationData.job?.title}</span> yet.
                    Share the job link to start receiving applications.
                  </p>
                  <div className="mt-6 flex items-center justify-center gap-2">
                    <a
                      href={`${window.location.origin}/apply/${applicationData.job?.job_id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/50 hover:bg-indigo-50 border border-slate-200 dark:border-slate-700 hover:border-indigo-200 rounded-xl flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 hover:text-indigo-700 font-mono transition-colors cursor-pointer"
                    >
                      <ExternalLink size={14} className="text-indigo-400" />
                      {window.location.origin}/apply/{applicationData.job?.job_id}
                    </a>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(`${window.location.origin}/apply/${applicationData.job?.job_id}`);
                        Swal.fire({ title: 'Copied!', text: 'Job link copied to clipboard.', icon: 'success', toast: true, position: 'top-end', showConfirmButton: false, timer: 2000 });
                      }}
                      className="p-2.5 bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:bg-slate-900/50 dark:hover:bg-slate-700 hover:border-indigo-200 text-slate-500 dark:text-slate-400 hover:text-indigo-600 rounded-xl cursor-pointer transition-colors"
                      title="Copy Link"
                    >
                      <Copy size={16} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-900/50/80">
                      <tr className="border-b border-slate-200 dark:border-slate-700">
                        <th className="py-3 px-3 sm:px-4 text-[0.7rem] font-extrabold uppercase text-slate-400 tracking-wider">Candidate</th>
                        <th className="py-3 px-3 sm:px-4 text-[0.7rem] font-extrabold uppercase text-slate-400 tracking-wider">Contact</th>
                        <th className="py-3 px-3 sm:px-4 text-[0.7rem] font-extrabold uppercase text-slate-400 tracking-wider">Resume</th>
                        <th className="py-3 px-3 sm:px-4 text-[0.7rem] font-extrabold uppercase text-slate-400 tracking-wider">Match Score</th>
                        <th className="py-3 px-3 sm:px-4 text-[0.7rem] font-extrabold uppercase text-slate-400 tracking-wider hidden lg:table-cell">Applied</th>
                        <th className="py-3 px-3 sm:px-4 text-[0.7rem] font-extrabold uppercase text-slate-400 tracking-wider">Status</th>
                        <th className="py-3 px-3 sm:px-4 text-[0.7rem] font-extrabold uppercase text-slate-400 tracking-wider text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {applicationData.list.map(app => {
                        const statusStyles = {
                          'Pending Review': 'bg-amber-50 text-amber-700 border-amber-200',
                          'Shortlisted': 'bg-indigo-50 text-indigo-700 border-indigo-200',
                          'Interview Scheduled': 'bg-blue-50 text-blue-700 border-blue-200',
                          'Rejected': 'bg-rose-50 text-rose-600 border-rose-200',
                          'Hired': 'bg-emerald-50 text-emerald-700 border-emerald-200',
                        };
                        const st = app.status || 'Pending Review';
                        const matchEval = evaluateCandidateMatch(app, applicationData.job);

                        return (
                          <tr key={app._id} className="hover:bg-slate-50 dark:bg-slate-900/50 dark:hover:bg-slate-700/60 transition-colors group">
                            <td className="py-3 px-3 sm:px-4">
                                <div className="flex items-center gap-3">
                                  <div className="w-9 h-9 rounded-xl text-white font-black text-sm flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/30" style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)' }}>
                                    {(app.name || '?')[0].toUpperCase()}
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <p className="font-bold text-slate-800 dark:text-slate-100 text-sm">{app.name || '—'}</p>
                                      <span className="text-[10px] font-mono font-bold text-slate-400">
                                        {formatCandidateId(app)}
                                      </span>
                                    </div>
                                    {app.linkedin_url && (
                                      <a href={app.linkedin_url} target="_blank" rel="noreferrer"
                                        className="text-[0.68rem] text-indigo-500 hover:underline flex items-center gap-0.5">
                                        <ExternalLink size={9} /> LinkedIn
                                      </a>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 sm:px-4">
                                <div className="flex flex-col gap-1">
                                  <span className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 font-medium w-full max-w-[140px] xl:max-w-[180px]">
                                    <Mail size={11} className="text-indigo-400 shrink-0" /><span className="truncate">{app.candidate_email || app.email || '—'}</span>
                                  </span>
                                  <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                    <Phone size={11} className="text-teal-400 shrink-0" />{app.phone || '—'}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3 px-3 sm:px-4">
                                {app.resume_url || app.resume_text ? (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedResumeApp(app)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl border border-indigo-100 transition-all cursor-pointer shadow-sm hover:scale-[1.02]"
                                    title="View Candidate Resume"
                                  >
                                    <FileText size={13} className="text-indigo-600" /> Resume
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-400 font-medium">Not provided</span>
                                )}
                              </td>
                              <td className="py-3 px-3 sm:px-4">
                                <div className="flex flex-col gap-1 items-start">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`text-xs font-black ${matchEval.matchCategory.colorClass}`}>
                                      {matchEval.overallScore}%
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${matchEval.matchCategory.badgeClass}`}>
                                      {matchEval.matchCategory.label}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {matchEval.skillsAlignment.matchRatio} skills
                                  </span>
                                </div>
                              </td>
                              <td className="py-3 px-3 sm:px-4 hidden lg:table-cell">
                                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                                  {app.applied_at
                                    ? new Date(app.applied_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                                    : '—'}
                                </span>
                              </td>
                              <td className="py-3 px-3 sm:px-4">
                                <div className="flex flex-col gap-1 items-start">
                                  <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[0.68rem] font-bold border ${statusStyles[st] || 'bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'}`}>
                                    {st}
                                  </span>
                                  {app.last_action_by_name ? (
                                    <div className="flex flex-col text-[0.68rem] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50/80 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700/60 max-w-[170px]" title={`Action taken by ${app.last_action_by_name} (${app.last_action_by_role || 'Admin'})`}>
                                      <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 truncate">
                                        <UserCheck size={11} className="text-indigo-600 shrink-0" />
                                        <span>by {app.last_action_by_name}</span>
                                        {app.last_action_by_role && (
                                          <span className="text-[0.6rem] text-slate-400 uppercase font-bold">({app.last_action_by_role})</span>
                                        )}
                                      </span>
                                      {app.last_action_at && (
                                        <span className="text-[0.6rem] text-slate-400 font-mono">
                                          {new Date(app.last_action_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[0.62rem] text-slate-400 italic">No action yet</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3 sm:px-4 text-right">
                                <div className="flex flex-col items-end justify-center gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedCandidateForDetails(app)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer shadow-xs hover:border-indigo-300"
                                      title="View Detailed Candidate Breakdown"
                                    >
                                      <Eye size={12} className="text-indigo-600 dark:text-indigo-400" /> Details
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleScheduleInterview(app)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-bold rounded-xl shadow-sm hover:shadow-indigo-500/25 transition-all cursor-pointer whitespace-nowrap active:scale-95"
                                      title="Schedule interview for candidate"
                                    >
                                      <Calendar size={12} /> {st === 'Interview Scheduled' ? 'Reschedule' : 'Schedule'}
                                    </button>
                                  </div>
                                  <select
                                    value={st}
                                    onChange={e => {
                                      if (e.target.value === '__SCHEDULE__') {
                                        handleScheduleInterview(app);
                                      } else {
                                        handleStatusChange(app, e.target.value);
                                      }
                                    }}
                                    className="text-[11px] font-bold px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all hover:border-indigo-300 w-[110px]"
                                  >
                                    <option value="__SCHEDULE__">📅 Schedule...</option>
                                    <option disabled>──────────</option>
                                    {['Pending Review', 'Shortlisted', 'Interview Scheduled', 'Rejected', 'Hired'].map(s => (
                                      <option key={s} value={s}>{s}</option>
                                    ))}
                                  </select>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
            </div>

            {/* Footer */}
            <div className="px-8 py-5 border-t border-border flex items-center justify-between bg-card">
              <div className="flex items-center gap-4">
                <p className="text-xs text-muted-foreground font-medium">
                  Job ID: <span className="font-mono font-bold text-foreground">{applicationData.job?.job_id}</span>
                </p>
                <div className="h-4 w-px bg-border"></div>
                <a
                  href={`${window.location.origin}/apply/${applicationData.job?.job_id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-mono font-medium transition-colors"
                >
                  <ExternalLink size={12} /> {window.location.origin}/apply/{applicationData.job?.job_id}
                </a>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`${window.location.origin}/apply/${applicationData.job?.job_id}`);
                    Swal.fire({ title: 'Copied!', text: 'Job link copied to clipboard.', icon: 'success', toast: true, position: 'top-end', showConfirmButton: false, timer: 2000 });
                  }}
                  className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors cursor-pointer"
                  title="Copy Link"
                >
                  <Copy size={14} />
                </button>
              </div>
              <button
                onClick={closeApplications}
                className="px-6 py-2.5 rounded-xl bg-secondary hover:bg-muted text-foreground font-bold text-sm border border-border cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Job Details / Apply Modal ───────────────────── */}
      {selectedJobDetails && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[100] flex items-center justify-center p-4 sm:p-6 pt-16 sm:pt-20" onClick={() => setSelectedJobDetails(null)}>
          <div
            className="bg-card border border-border rounded-[2rem] shadow-2xl w-full max-w-2xl max-h-[80vh] overflow-hidden flex flex-col relative z-10 my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-7 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between relative z-10 bg-slate-50/50 dark:bg-slate-900/60">
              <div className="flex items-center gap-4 overflow-hidden pr-4">
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-gradient-to-tr from-indigo-600 via-purple-600 to-pink-500 text-white shadow-lg shrink-0">
                  <Briefcase size={24} />
                </div>
                <div className="overflow-hidden">
                  <h2 className="text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight truncate">{selectedJobDetails.title}</h2>
                  <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                    <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1"><MapPin size={11} /> {(selectedJobDetails.location || '').replace(/\s*\/\s*(?:Remote|Hybrid|On-site)/gi, '').trim() || selectedJobDetails.location}</span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.65rem] font-bold border ${WORK_MODE_STYLES[selectedJobDetails.workMode] || 'bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'}`}>
                      <Clock size={10} /> {selectedJobDetails.workMode}
                    </span>
                    <JobStatusSwitch
                      job={selectedJobDetails}
                      compact
                      updating={statusUpdatingJobId === (selectedJobDetails.job_id || selectedJobDetails._id)}
                      onToggle={handleToggleJobStatus}
                    />
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/50/80 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                      <User size={11} className="text-indigo-500" />
                      Created by <strong className="text-slate-700 dark:text-slate-200">{selectedJobDetails.created_by_name || selectedJobDetails.created_by || 'Admin'}</strong>
                      {selectedJobDetails.created_by_role && <span className="text-[0.62rem] text-slate-400 uppercase">({selectedJobDetails.created_by_role})</span>}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded-lg border border-indigo-100 dark:border-indigo-800">
                      <Clock size={11} /> Posted {formatRelativeTime(selectedJobDetails.created_at, selectedJobDetails._id)}
                    </span>
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedJobDetails(null)}
                className="w-9 h-9 flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800/50 hover:bg-rose-100 text-slate-500 dark:text-slate-400 hover:text-rose-600 border-none cursor-pointer transition-colors shrink-0"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>

            <div className="p-7 overflow-y-auto space-y-6 relative z-10">
              <div className="grid grid-cols-3 gap-4">
                <div className="bg-amber-500/10 dark:bg-amber-500/15 rounded-2xl p-4 border border-amber-500/30">
                  <div className="flex items-center gap-1.5 text-[0.65rem] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider mb-1.5">
                    <Target size={11} /> Experience
                  </div>
                  <p className="font-black text-amber-700 dark:text-amber-300 text-sm">{selectedJobDetails.experience}</p>
                </div>
                <div className="bg-emerald-500/10 dark:bg-emerald-500/15 rounded-2xl p-4 border border-emerald-500/30">
                  <div className="flex items-center gap-1.5 text-[0.65rem] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1.5">
                    <Wallet size={11} /> Salary
                  </div>
                  <p className="font-black text-emerald-700 dark:text-emerald-300 text-sm">{selectedJobDetails.salary || 'Not specified'}</p>
                </div>
                <div className="bg-indigo-500/10 dark:bg-indigo-500/15 rounded-2xl p-4 border border-indigo-500/30">
                  <div className="flex items-center gap-1.5 text-[0.65rem] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider mb-1.5">
                    <BookOpen size={11} /> Bond
                  </div>
                  <p className="font-black text-indigo-700 dark:text-indigo-300 text-sm">{selectedJobDetails.bond || 'No Bond'}</p>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 mb-3">
                  <FileText size={15} className="text-indigo-500" /> Job Description
                </h4>
                <NeatJobDescription description={selectedJobDetails.description} />
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">Required Skills</h4>
                <div className="flex flex-wrap gap-2">
                  {selectedJobDetails.skills.split(',').map((skill, i) => (
                    <span key={i} className="px-3 py-1.5 bg-indigo-50 text-indigo-700 rounded-xl text-sm font-bold border border-indigo-100/60">
                      {skill.trim()}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-7 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 relative z-10">
              <button
                onClick={() => {
                  const job = selectedJobDetails;
                  setSelectedJobDetails(null);
                  openApplications(job);
                }}
                className="flex items-center gap-2 px-5 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-sm border-none cursor-pointer shadow-md shadow-teal-500/25 transition-all hover:-translate-y-0.5 active:translate-y-0"
              >
                <Users size={16} /> View Applications
              </button>
              <button
                onClick={() => handleCopyJobLink(selectedJobDetails)}
                className="flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-sm border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
                title="Copy Public Apply Link"
              >
                <Copy size={15} className="text-indigo-600 dark:text-indigo-400" /> Copy Link
              </button>
              <button
                onClick={() => {
                  const job = selectedJobDetails;
                  setSelectedJobDetails(null);
                  handleEditJob(job);
                }}
                className="flex items-center gap-2 px-4 py-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/80 hover:bg-indigo-100 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 font-bold text-sm border border-indigo-200 dark:border-indigo-800 cursor-pointer transition-colors"
              >
                <Pencil size={15} /> Edit
              </button>
              <button
                onClick={(e) => {
                  const job = selectedJobDetails;
                  confirmDeleteJob(job, e);
                }}
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/80 hover:bg-rose-100 dark:hover:bg-rose-900 text-rose-600 dark:text-rose-400 font-bold text-sm border border-rose-200 dark:border-rose-800 cursor-pointer transition-colors"
                title="Delete Job"
              >
                <Trash2 size={16} />
              </button>

              <button
                type="button"
                disabled={statusUpdatingJobId === (selectedJobDetails.job_id || selectedJobDetails._id)}
                onClick={(e) => handleToggleJobStatus(selectedJobDetails, e)}
                className={`flex items-center gap-2 px-4 py-3 rounded-xl font-bold text-sm border cursor-pointer transition-colors disabled:opacity-60 ${
                  isJobActive(selectedJobDetails)
                    ? 'bg-amber-50 dark:bg-amber-950/70 hover:bg-amber-100 dark:hover:bg-amber-900 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    : 'bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-100 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                }`}
              >
                <Power size={15} /> {isJobActive(selectedJobDetails) ? 'Deactivate' : 'Activate'}
              </button>

              <button
                disabled={!isJobActive(selectedJobDetails)}
                onClick={() => setShowApplyModal(true)}
                title={isJobActive(selectedJobDetails) ? 'Apply for this job' : 'Activate this job opening before applying'}
                className={`ml-auto flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-sm border-none transition-all ${
                  isJobActive(selectedJobDetails)
                    ? 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white cursor-pointer shadow-lg shadow-indigo-500/30 hover:-translate-y-0.5 active:translate-y-0'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed opacity-75'
                }`}
              >
                <Zap size={16} /> {isJobActive(selectedJobDetails) ? 'Apply for Job' : 'Applications Closed'} <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Apply Modal ─────────────────────────────────── */}
      {showApplyModal && selectedJobDetails && (
        <JobApplicationModal
          job={selectedJobDetails}
          onClose={() => setShowApplyModal(false)}
        />
      )}

      {/* ── Resume & Application Viewer Modal ────────────── */}
      {selectedResumeApp && (
        <ResumeViewerModal
          application={selectedResumeApp}
          job={applicationData.job}
          onClose={() => setSelectedResumeApp(null)}
          onStatusChange={(newStatus) => handleStatusChange(selectedResumeApp, newStatus)}
          onSchedule={() => {
            const app = selectedResumeApp;
            setSelectedResumeApp(null);
            handleScheduleInterview(app);
          }}
          API_BASE_URL={API_BASE_URL}
        />
      )}

      {/* ── AI Job Description & Post Modal ──────────────── */}
      {showAiJobModal && (
        <React.Suspense fallback={null}>
          <AiJobPostModal
            isOpen={showAiJobModal}
            onClose={() => setShowAiJobModal(false)}
            onJobPosted={async () => {
              if (statusFilter === 'inactive') {
                setStatusFilter('all');
              }
              setCurrentPage(1);
              await fetchJobs(1, statusFilter === 'inactive' ? 'all' : statusFilter);
            }}
            API_BASE_URL={API_BASE_URL}
            authHeaders={authHeaders}
            adminUser={adminUser}
          />
        </React.Suspense>
      )}

      {/* ── Candidate Comparison Modal ───────────────────── */}
      {comparisonModalData.isOpen && comparisonModalData.job && (
        <CandidateComparisonModal
          isOpen={comparisonModalData.isOpen}
          onClose={() => setComparisonModalData({ isOpen: false, job: null, candidates: [] })}
          job={comparisonModalData.job}
          candidates={comparisonModalData.candidates}
          onViewDetails={(cand) => setSelectedCandidateForDetails(cand)}
          onScheduleInterview={(cand) => handleScheduleInterview(cand, comparisonModalData.job)}
        />
      )}

      {/* ── Candidate Details Modal ──────────────────────── */}
      {selectedCandidateForDetails && (comparisonModalData.job || applicationData.job) && (
        <CandidateDetailsModal
          isOpen={Boolean(selectedCandidateForDetails)}
          onClose={() => setSelectedCandidateForDetails(null)}
          candidate={selectedCandidateForDetails}
          job={comparisonModalData.job || applicationData.job}
          onScheduleInterview={(cand) => handleScheduleInterview(cand, comparisonModalData.job || applicationData.job)}
          onViewResume={(cand) => setSelectedResumeApp(cand)}
        />
      )}
    </div>
  );
}

// ─── Component: ResumeViewerModal ──────────────────────────────────────────
function ResumeViewerModal({ application, job, onClose, onSchedule, onStatusChange, API_BASE_URL }) {
  const [activeTab, setActiveTab] = useState(
    application.resume_url || application.resume_text ? 'resume' : 'coverLetter'
  );
  const [copied, setCopied] = useState(false);

  const getFullUrl = (rawUrl, type = 'resume') => {
    if (!rawUrl) return '';
    
    // If it's a Cloudinary raw URL, wrap it in Google Docs Viewer so it renders inline instead of downloading
    if (rawUrl.includes('res.cloudinary.com') && rawUrl.includes('/raw/upload/')) {
      return `https://docs.google.com/viewer?url=${encodeURIComponent(rawUrl)}&embedded=true`;
    }

    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('blob:')) {
      return rawUrl;
    }
    const cleanPath = rawUrl.replace(/^\/+/, '');
    if (!cleanPath.includes('/')) {
        return `${API_BASE_URL}/api/public/${type === 'resume' ? 'resumes' : 'cover_letters'}/${cleanPath}`;
    }
    return `${API_BASE_URL}/${cleanPath}`;
  };

  const resumeFullUrl = getFullUrl(application.resume_url, 'resume');
  const coverLetterFullUrl = getFullUrl(application.cover_letter_url, 'cover_letter');
  const isPdf = application.resume_url && (
    application.resume_url.toLowerCase().endsWith('.pdf') ||
    application.resume_filename?.toLowerCase().endsWith('.pdf')
  );

  const handleCopy = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const statusStyles = {
    'Pending Review': 'bg-amber-50 text-amber-700 border-amber-200',
    'Shortlisted': 'bg-indigo-50 text-indigo-700 border-indigo-200',
    'Interview Scheduled': 'bg-blue-50 text-blue-700 border-blue-200',
    'Rejected': 'bg-rose-50 text-rose-600 border-rose-200',
    'Hired': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  };

  const historyList = application.action_history && application.action_history.length > 0
    ? application.action_history
    : application.last_action_by_name
      ? [{
        status: application.status || 'Updated',
        action: `Status changed to ${application.status || 'Updated'}`,
        action_by_name: application.last_action_by_name,
        action_by_role: application.last_action_by_role || 'Admin',
        timestamp: application.last_action_at,
      }]
      : [];

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md animate-fadeIn">
      <div className="bg-white dark:bg-slate-800/60 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-scaleUp">
        {/* Header */}
        <div className="px-7 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-4 min-w-0 pr-4">
            <div className="w-12 h-12 rounded-2xl text-white font-extrabold text-lg flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/30" style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)' }}>
              {(application.name || '?')[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight truncate">{application.name || 'Candidate'}</h3>
                <span className={`px-2.5 py-0.5 rounded-full text-[0.7rem] font-bold border ${statusStyles[application.status] || 'bg-indigo-50 text-indigo-700 border-indigo-100 dark:bg-indigo-950/80 dark:text-indigo-300 dark:border-indigo-800'}`}>
                  {application.status || 'Pending Review'}
                </span>
                {application.last_action_by_name && (
                  <span className="inline-flex items-center gap-1 text-[0.68rem] bg-indigo-50 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-200 font-semibold px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800">
                    <UserCheck size={11} className="text-indigo-600 dark:text-indigo-400" />
                    Last Action by <strong className="font-bold">{application.last_action_by_name}</strong>
                    {application.last_action_by_role && <span className="text-[0.6rem] uppercase text-indigo-500 dark:text-indigo-400">({application.last_action_by_role})</span>}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-4 mt-1 text-xs text-slate-600 dark:text-slate-300 font-medium flex-wrap">
                <span className="flex items-center gap-1"><Mail size={12} className="text-indigo-500" /> {application.candidate_email || application.email || '—'}</span>
                {application.phone && <span className="flex items-center gap-1"><Phone size={12} className="text-teal-600 dark:text-teal-400" /> {formatPhoneNumber(application.phone)}</span>}
                {job?.title && <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400 font-semibold">• Applied for <span className="text-indigo-600 dark:text-indigo-400">{job.title}</span></span>}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer border-none"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Switcher & Actions */}
        <div className="px-7 pt-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {(application.resume_url || application.resume_text) && (
              <button
                type="button"
                onClick={() => setActiveTab('resume')}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer border-b-2 ${activeTab === 'resume'
                    ? 'border-indigo-600 text-indigo-700 bg-white dark:bg-slate-800/60 shadow-sm'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:text-slate-100'
                  }`}
              >
                <FileText size={14} /> Resume Document
              </button>
            )}
            {application.resume_text && (
              <button
                type="button"
                onClick={() => setActiveTab('parsedText')}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer border-b-2 ${activeTab === 'parsedText'
                    ? 'border-indigo-600 text-indigo-700 bg-white dark:bg-slate-800/60 shadow-sm'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:text-slate-100'
                  }`}
              >
                <FileCheck size={14} /> Extracted Text
              </button>
            )}
            {(application.cover_letter || application.cover_letter_url) && (
              <button
                type="button"
                onClick={() => setActiveTab('coverLetter')}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer border-b-2 ${activeTab === 'coverLetter'
                    ? 'border-indigo-600 text-indigo-700 bg-white dark:bg-slate-800/60 shadow-sm'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:text-slate-100'
                  }`}
              >
                <BookOpen size={14} /> Cover Letter
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer border-b-2 ${activeTab === 'history'
                  ? 'border-indigo-600 text-indigo-700 bg-white dark:bg-slate-800/60 shadow-sm'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:text-slate-100'
                }`}
            >
              <History size={14} /> Action History
              {historyList.length > 0 && (
                <span className="px-1.5 py-0.2 bg-indigo-100 text-indigo-700 rounded-full text-[0.62rem] font-bold">
                  {historyList.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 pb-2">
            {activeTab === 'parsedText' && application.resume_text && (
              <button
                type="button"
                onClick={() => handleCopy(application.resume_text)}
                className="flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:bg-slate-900/50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg shadow-sm transition-all cursor-pointer"
              >
                {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                {copied ? 'Copied' : 'Copy Text'}
              </button>
            )}
            {application.resume_url && (
              <a
                href={resumeFullUrl}
                target="_blank"
                rel="noreferrer"
                download
                className="flex items-center gap-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg transition-all"
              >
                <Download size={12} /> Download Original
              </a>
            )}
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-900/50">
          {activeTab === 'resume' && (
            <div>
              {resumeFullUrl && isPdf ? (
                <div className="w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-inner bg-white dark:bg-slate-800/60">
                  <iframe
                    src={`${resumeFullUrl}#toolbar=0&navpanes=0&view=FitH`}
                    title="Candidate Resume"
                    className="w-full h-[540px] border-none"
                  />
                </div>
              ) : resumeFullUrl ? (
                <div className="p-8 text-center bg-white dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto shadow-inner">
                    <FileText size={32} />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-slate-800 dark:text-slate-100 text-base">Resume File Attached</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">{application.resume_filename || application.resume_url}</p>
                  </div>
                  <div className="flex justify-center gap-3 pt-2">
                    <a
                      href={resumeFullUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-md transition-all flex items-center gap-2"
                    >
                      <ExternalLink size={14} /> Open in New Tab
                    </a>
                    <a
                      href={resumeFullUrl}
                      download
                      className="px-5 py-2.5 bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition-all flex items-center gap-2"
                    >
                      <Download size={14} /> Download Document
                    </a>
                  </div>
                  {application.resume_text && (
                    <div className="mt-6 text-left border-t border-slate-100 dark:border-slate-800 pt-5">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                        <FileCheck size={13} className="text-indigo-500" /> Extracted Resume Content
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700 max-h-[250px] overflow-y-auto leading-relaxed">
                        {application.resume_text}
                      </pre>
                    </div>
                  )}
                </div>
              ) : application.resume_text ? (
                <div className="bg-white dark:bg-slate-800/60 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                    <FileText size={14} className="text-indigo-500" /> Candidate Resume Content
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-900/50 p-5 rounded-xl border border-slate-100 dark:border-slate-800 max-h-[500px] overflow-y-auto leading-relaxed shadow-inner font-medium">
                    {application.resume_text}
                  </pre>
                </div>
              ) : (
                <div className="text-center py-16 text-slate-400 text-sm">
                  No resume file or text available for this candidate.
                </div>
              )}
            </div>
          )}

          {activeTab === 'parsedText' && (
            <div className="bg-white dark:bg-slate-800/60 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-indigo-500" /> AI Parsed Text
                </span>
                <span className="text-[0.7rem] text-slate-400 font-mono font-semibold">
                  {application.resume_text?.length || 0} characters
                </span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-900/50 p-5 rounded-xl border border-slate-100 dark:border-slate-800 max-h-[520px] overflow-y-auto leading-relaxed shadow-inner font-medium">
                {application.resume_text}
              </pre>
            </div>
          )}

          {activeTab === 'coverLetter' && (
            <div className="bg-white dark:bg-slate-800/60 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <BookOpen size={14} className="text-indigo-500" /> Cover Letter
              </div>
              {application.cover_letter ? (
                <div className="text-sm text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900/50 p-5 rounded-xl border border-slate-100 dark:border-slate-800 leading-relaxed whitespace-pre-wrap">
                  {application.cover_letter}
                </div>
              ) : coverLetterFullUrl ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Cover letter file attached.</p>
                  <a
                    href={coverLetterFullUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white text-xs font-bold rounded-xl"
                  >
                    <Download size={14} /> Download Cover Letter
                  </a>
                </div>
              ) : (
                <div className="text-center py-12 text-slate-400 text-sm">
                  No cover letter provided.
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-800/60 p-6 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm">
                <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <History size={16} className="text-indigo-600" />
                      Candidate Audit Trail & Action History
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Log of all actions (shortlisting, scheduling, hiring, rejection) performed on this candidate.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-lg border border-indigo-100">
                    {historyList.length} Action{historyList.length !== 1 ? 's' : ''} Logged
                  </span>
                </div>

                {historyList.length === 0 ? (
                  <div className="text-center py-12 text-slate-400">
                    <UserCheck size={32} className="mx-auto text-slate-300 mb-2" />
                    <p className="text-xs font-semibold">No status changes or recruiter actions logged yet.</p>
                    <p className="text-[0.7rem] text-slate-400 mt-1">Actions taken via the buttons below will appear here automatically.</p>
                  </div>
                ) : (
                  <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                    {historyList.map((item, idx) => (
                      <div key={idx} className="relative flex items-start gap-4">
                        <div className="absolute -left-6 top-0.5 w-5 h-5 rounded-full bg-white dark:bg-slate-800/60 border-2 border-indigo-600 flex items-center justify-center shadow-xs">
                          <div className="w-2 h-2 rounded-full bg-indigo-600" />
                        </div>
                        <div className="flex-1 bg-slate-50 dark:bg-slate-900/50 rounded-xl p-4 border border-slate-200 dark:border-slate-700/70">
                          <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
                            <span className={`px-2 py-0.5 rounded-md text-xs font-extrabold border ${statusStyles[item.status] || 'bg-slate-100 dark:bg-slate-800/50 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'}`}>
                              {item.status || item.action || 'Action Taken'}
                            </span>
                            {item.timestamp && (
                              <span className="text-[0.7rem] font-mono text-slate-400">
                                {new Date(item.timestamp).toLocaleDateString('en-IN', {
                                  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
                                })}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-400 mt-2 flex items-center gap-2 flex-wrap">
                            <span className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                              <UserCheck size={13} className="text-indigo-600" />
                              {item.action_by_name || 'Admin'}
                            </span>
                            {item.action_by_role && (
                              <span className="text-[0.65rem] bg-indigo-50 text-indigo-700 px-1.5 py-0.2 rounded font-bold uppercase border border-indigo-100">
                                {item.action_by_role}
                              </span>
                            )}
                            {item.action_by_email && (
                              <span className="text-[0.7rem] text-slate-400">({item.action_by_email})</span>
                            )}
                          </div>
                          {item.notes && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 italic bg-white dark:bg-slate-800/60 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                              Note: {item.notes}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer with Quick Action Controls */}
        <div className="px-7 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-800/60 flex-wrap gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider mr-1">Change Status:</span>
            {['Shortlisted', 'Hired', 'Rejected'].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onStatusChange && onStatusChange(s)}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${application.status === s
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:bg-slate-900/50 dark:hover:bg-slate-700'
                  }`}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer border-none"
            >
              Close
            </button>
            <button
              type="button"
              onClick={onSchedule}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-extrabold shadow-lg shadow-indigo-500/25 transition-all hover:scale-[1.02] active:scale-95 cursor-pointer border-none"
            >
              <Calendar size={14} /> Schedule Interview for {application.name?.split(' ')[0] || 'Candidate'} <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


// ─── Component: NeatJobDescription ─────────────────────────────────────────
function NeatJobDescription({ description }) {
  if (!description) return null;

  // Completely strip out any "How to Apply" section and trailing text
  let cleanDesc = description
    .replace(/(?:^|\n)#*\s*How to Apply[\s\S]*$/gi, '')
    .trim();

  // If text doesn't contain standard sections, render with whitespace-pre-line
  if (!cleanDesc.includes('Job Summary') && !cleanDesc.includes('Key Responsibilities')) {
    return (
      <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line bg-slate-50 dark:bg-slate-900/50 rounded-2xl p-5 border border-slate-100 dark:border-slate-800">
        {cleanDesc}
      </div>
    );
  }

  // Parse structured sections
  const sections = [];
  const lines = cleanDesc.split('\n');
  let currentSection = { title: '', content: [] };

  const SECTION_TITLES = [
    'Job Summary',
    'Key Responsibilities',
    'Mandatory Certification Requirement',
    'Certification Requirement',
    'Certifications',
    'Certifications & Accreditations',
    'Required Technical Skills',
    'Qualifications & Soft Skills',
    'Qualifications & Requirements',
    'Qualifications'
  ];

  const isSectionHeader = (line) => {
    const trimmed = line.trim();
    return SECTION_TITLES.find(st => trimmed.toLowerCase() === st.toLowerCase() || trimmed.toLowerCase().startsWith(st.toLowerCase() + ':'));
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Filter out redundant metadata header lines already visible in modal header & stat cards
    if (trimmed.startsWith('Role:') || 
        trimmed.startsWith('Experience:') || 
        trimmed.startsWith('Fixed Salary') || 
        trimmed.startsWith('Service Agreement:') || 
        trimmed.startsWith('Employment Type:') || 
        trimmed.startsWith('Location:') || 
        trimmed.startsWith('Job Description:')) {
      continue;
    }

    // Stop parsing if any How to Apply section appears
    if (trimmed.toLowerCase().includes('how to apply')) {
      break;
    }

    const matchedSection = isSectionHeader(trimmed);
    if (matchedSection) {
      if (currentSection.title || currentSection.content.length > 0) {
        sections.push(currentSection);
      }
      currentSection = { title: matchedSection, content: [] };
      continue;
    }

    currentSection.content.push(trimmed);
  }

  if (currentSection.title || currentSection.content.length > 0) {
    sections.push(currentSection);
  }

  // Check if this is a Python job to filter out mismatched legacy Java skills
  const isPythonJob = cleanDesc.toLowerCase().includes('python');

  return (
    <div className="space-y-4">
      {/* Sections rendering: Job Summary, Key Responsibilities, Technical Skills (matching), Qualifications */}
      {sections.map((sec, idx) => {
        // Skip duplicate Employment Terms or How to Apply if present
        if (sec.title.toLowerCase().includes('employment terms') || sec.title.toLowerCase().includes('how to apply')) {
          return null;
        }

        if (sec.title.toLowerCase().includes('certification')) {
          return (
            <div key={idx} className="bg-amber-500/10 dark:bg-amber-500/15 p-5 rounded-2xl border border-amber-500/30 shadow-xs">
              <h5 className="text-xs font-black uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-3 flex items-center gap-1.5">
                <Award size={15} /> {sec.title}
              </h5>
              <ul className="space-y-2">
                {sec.content.map((item, cIdx) => (
                  <li key={cIdx} className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed flex items-start gap-2">
                    <span className="text-amber-500 font-bold shrink-0 mt-0.5">•</span>
                    <span>{item.replace(/^[•\-\*]\s*/, '')}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        }

        if (sec.title === 'Job Summary') {
          return (
            <div key={idx} className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <h5 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-2 flex items-center gap-1.5">
                <FileText size={14} /> Job Summary
              </h5>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                {sec.content.join(' ')}
              </p>
            </div>
          );
        }

        if (sec.title === 'Key Responsibilities') {
          return (
            <div key={idx} className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <h5 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-3 flex items-center gap-1.5">
                <Target size={14} /> Key Responsibilities
              </h5>
              <ul className="space-y-2.5">
                {sec.content.map((item, cIdx) => {
                  const cleanItem = item.replace(/^[•\-\*]\s*/, '');
                  const colonIdx = cleanItem.indexOf(':');
                  if (colonIdx > 0 && colonIdx < 35) {
                    const tag = cleanItem.substring(0, colonIdx);
                    const desc = cleanItem.substring(colonIdx + 1);
                    return (
                      <li key={cIdx} className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed flex items-start gap-2.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
                        <span><strong className="text-slate-900 dark:text-slate-100 font-bold">{tag}:</strong>{desc}</span>
                      </li>
                    );
                  }
                  return (
                    <li key={cIdx} className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed flex items-start gap-2.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
                      <span>{cleanItem}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        }

        if (sec.title === 'Required Technical Skills') {
          // If a python job has legacy mismatched Java technical skills, skip it to avoid confusing the user
          const hasMismatchedJava = isPythonJob && sec.content.some(c => c.toLowerCase().includes('java 8') || c.toLowerCase().includes('spring boot'));
          if (hasMismatchedJava) {
            return null;
          }

          return (
            <div key={idx} className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <h5 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-3 flex items-center gap-1.5">
                <Zap size={14} /> Technical Competencies
              </h5>
              <div className="space-y-2">
                {sec.content.map((item, cIdx) => {
                  const cleanItem = item.replace(/^[•\-\*]\s*/, '');
                  const [domain, ...rest] = cleanItem.split(':');
                  if (rest.length > 0) {
                    return (
                      <div key={cIdx} className="flex flex-col sm:flex-row sm:items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 text-xs gap-1.5">
                        <span className="font-bold text-slate-800 dark:text-slate-200 sm:w-1/3">{domain.trim()}</span>
                        <span className="text-slate-600 dark:text-slate-400 sm:w-2/3 font-medium">{rest.join(':').trim()}</span>
                      </div>
                    );
                  }
                  return (
                    <div key={cIdx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs text-slate-600 dark:text-slate-300 font-medium">
                      {cleanItem}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        if (sec.title.includes('Qualifications')) {
          return (
            <div key={idx} className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <h5 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-2.5 flex items-center gap-1.5">
                <BookOpen size={14} /> {sec.title}
              </h5>
              <ul className="space-y-2">
                {sec.content.map((item, cIdx) => (
                  <li key={cIdx} className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 flex items-start gap-2">
                    <span className="text-indigo-500 font-bold">•</span>
                    <span>{item.replace(/^[•\-\*]\s*/, '')}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        }

        return (
          <div key={idx} className="bg-white dark:bg-slate-800/80 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            {sec.title && <h5 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">{sec.title}</h5>}
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line font-medium">
              {sec.content.join('\n')}
            </p>
          </div>
        );
      })}
    </div>
  );
}
