import React, { useEffect, useState, useRef } from "react";
import Swal from 'sweetalert2';
import { useOutletContext, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { loadSuperAdminDashboard, loadRecruitmentFunnel, loadPlatformAnalytics, loadLiveSessions } from "@/store/slices/dashboardSlice";
import { CandidateTable, CandidateFilters } from "../../components/admin/AdminSubComponents";
import CandidateDialog from "../../components/superadmin/CandidateDialog";
import CallDetailsModal from "../admin/CallDetailsModal";
import { getComputedStatus } from "../../utils/adminFormatters";
import {
  setSelectedIds,
  setCurrentPage,
  setSearchTerm,
  setStartDate,
  setEndDate,
  setStatusFilter,
  setSortBy,
  setAdminFilter,
  setPipelineFilter,
  setPositionFilter,
  handleSuperAdminBulkDelete,
  handleSuperAdminExportExcel
} from "../../store/slices/candidatesSlice";
import { handleDeleteSession } from "../../store/slices/interviewSlice";
import {
  Mic,
  Star,
  Target,
  Activity,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  TrendingUp,
  TrendingDown,
  Users,
  ArrowRight,
  Eye,
  LayoutGrid
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  FunnelChart,
  Funnel,
  LabelList,
  Tooltip as RTooltip
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { motion, useMotionValue, useTransform, animate } from "framer-motion";

function formatNum(n) {
  if (!n && n !== 0) return "0";
  return Number(n).toLocaleString();
}

function AnimatedNumber({ value, suffix = "", isDecimal = false }) {
  const numericValue = typeof value === 'string' ? parseFloat(value.replace(/,/g, '')) : (typeof value === 'number' ? value : 0);

  const count = useMotionValue(0);
  const display = useTransform(count, (latest) => {
    const val = isDecimal ? latest.toFixed(1) : Math.floor(latest);
    return formatNum(val) + suffix;
  });

  useEffect(() => {
    const controls = animate(count, numericValue, { duration: 0.5, ease: "easeOut" });
    return controls.stop;
  }, [numericValue, count]);

  return <motion.span>{display}</motion.span>;
}

function renderTrend(trend, goodIsUp = true) {
  if (trend == null) return <div className="text-[10px] text-slate-400">Loading...</div>;
  const isPositive = trend > 0;
  const isZero = trend === 0;

  let color = "text-slate-400";
  let Icon = TrendingUp;

  if (!isZero) {
    if (isPositive) {
      color = goodIsUp ? "text-emerald-500" : "text-rose-400";
      Icon = TrendingUp;
    } else {
      color = goodIsUp ? "text-rose-400" : "text-emerald-500";
      Icon = TrendingDown;
    }
  }

  return (
    <div className={`flex items-center justify-end ${color} text-[10px] font-bold`}>
      <Icon className="w-3 h-3 mr-0.5" /> {isPositive ? "+" : ""}{trend}%
    </div>
  );
}

export default function SuperDashboardPage() {
  const navigate = useNavigate();
  const { handleOpenLiveStreamAction, handleOpenMultiLiveStreamAction } = useOutletContext() || {};
  const dispatch = useDispatch();
  const adminUser = useSelector(state => state.auth.adminUser);
  const userFeatures = adminUser?.plan_features || [];

  // Per-stage navigation: each stage routes to the right filtered page
  const handlePipelineStageClick = (stageName) => {
    if (!stageName) return;
    const lower = stageName.toLowerCase();

    if (lower.includes('applications received')) {
      // All sessions (no filter)
      dispatch(setStatusFilter('all'));
      navigate('/superadmin/interviews');
    } else if (lower.includes('ai resume screening')) {
      // All interview sessions assigned
      dispatch(setStatusFilter('all'));
      navigate('/superadmin/interviews');
    } else if (lower.includes('ai voice screening')) {
      // AI calling candidates → AI Calling page
      navigate('/superadmin/ai-calling');
    } else if (lower.includes('ai interviews')) {
      // Completed interviews
      dispatch(setStatusFilter('completed'));
      navigate('/superadmin/interviews');
    } else if (lower.includes('qualified candidates')) {
      // Qualified / selected candidates page
      navigate('/superadmin/qualified-candidates');
    } else if (lower.includes('recruiter review')) {
      // Qualified candidates awaiting recruiter review
      navigate('/superadmin/qualified-candidates');
    } else if (lower.includes('candidates hired')) {
      // Hired candidates (decision = selected)
      navigate('/superadmin/qualified-candidates');
    } else if (lower.includes('offers released')) {
      // Offers sent → qualified candidates page (they received offer emails)
      navigate('/superadmin/qualified-candidates');
    } else if (lower.includes('rejected')) {
      navigate('/superadmin/rejected-candidates');
    } else {
      dispatch(setStatusFilter('all'));
      navigate('/superadmin/interviews');
    }
  };

  const {
    dbStats,
    ongoingMonitoredCount,
    ongoingLiveCount,
    ongoingAlertCount,
    ongoingSpeakingCount,
    ongoingCodingCount,
    liveSessions,
    status,
    funnelData: rawFunnelData,
    analyticsData,
    avgTimeToHire
  } = useSelector(state => state.dashboard);

  const { API_BASE_URL, token } = useSelector(state => state.auth);
  const selectedAdminFilter = useSelector(state => state.dashboard.selectedAdminFilter);

  const paginatedCandidates = useSelector(state => state.candidates.paginatedCandidates);
  const selectedIds = useSelector(state => state.candidates.selectedIds);
  const totalPages = useSelector(state => state.candidates.totalPages);
  const startIndex = useSelector(state => state.candidates.startIndex);
  const endIndex = useSelector(state => state.candidates.endIndex);
  const totalItems = useSelector(state => state.candidates.totalItems);
  const currentPage = useSelector(state => state.candidates.currentPage);

  const searchTerm = useSelector(state => state.candidates.searchTerm);
  const startDate = useSelector(state => state.candidates.startDate);
  const endDate = useSelector(state => state.candidates.endDate);
  const statusFilter = useSelector(state => state.candidates.statusFilter);
  const adminFilter = useSelector(state => state.candidates.adminFilter);
  const pipelineFilter = useSelector(state => state.candidates.pipelineFilter);
  const positionFilter = useSelector(state => state.candidates.positionFilter);
  const sortBy = useSelector(state => state.candidates.sortBy);

  const allCandidates = useSelector(state => state.candidates.candidates);
  const filteredCandidates = useSelector(state => state.candidates.filteredCandidates);

  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [adminsList, setAdminsList] = useState([]);
  const [showLivePicker, setShowLivePicker] = useState(false);
  const [livePickerLoading, setLivePickerLoading] = useState(false);
  const livePickerRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (livePickerRef.current && !livePickerRef.current.contains(event.target)) {
        setShowLivePicker(false);
      }
    }
    if (showLivePicker) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showLivePicker]);

  useEffect(() => {
    const fetchAdmins = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/super-admin/admins`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const json = await res.json();
        if (json && json.data) {
          setAdminsList(json.data);
        }
      } catch (e) {
        console.error('Failed to fetch admins:', e);
      }
    };
    if (token) {
      fetchAdmins();
    }
  }, [API_BASE_URL, token]);

  useEffect(() => {
    // Initial fetch without summaryOnly to populate the Candidates table
    dispatch(loadSuperAdminDashboard(selectedAdminFilter));
    dispatch(loadRecruitmentFunnel(selectedAdminFilter));
    dispatch(loadPlatformAnalytics(selectedAdminFilter));
    const interval = setInterval(() => {
      // Poll with summaryOnly to update stats without re-fetching all candidates
      dispatch(loadSuperAdminDashboard({ adminFilter: selectedAdminFilter, summaryOnly: true }));
      dispatch(loadRecruitmentFunnel(selectedAdminFilter));
      dispatch(loadPlatformAnalytics(selectedAdminFilter));
    }, 30000); // refresh every 30s
    return () => {
      clearInterval(interval);
      dispatch(setSelectedIds([]));
    }
  }, [dispatch, selectedAdminFilter]);

  const kpis = [
    { label: "Total AI Interviews", value: formatNum(dbStats?.total), delta: "", up: true, icon: Mic, tint: "from-violet-500/15 to-violet-500/0", navPath: "/superadmin/dashboard" },
    { label: "Active Today", value: formatNum(dbStats?.today), delta: "", up: true, icon: Activity, tint: "from-blue-500/15 to-blue-500/0", navPath: "/superadmin/dashboard" },
    { label: "Completed Interviews", value: formatNum(dbStats?.completed), delta: "", up: true, icon: CheckCircle2, tint: "from-emerald-500/15 to-emerald-500/0", navPath: "/superadmin/qualified-candidates" },
    { label: "Pending Interviews", value: formatNum(dbStats?.pending), delta: "", up: true, icon: Clock, tint: "from-amber-500/15 to-amber-500/0", navPath: "/superadmin/dashboard" },
    { label: "Avg AI Score", value: `${dbStats?.avg_score || 0}%`, delta: "", up: true, icon: Star, tint: "from-fuchsia-500/15 to-fuchsia-500/0", navPath: "/superadmin/qualified-candidates" },
    { label: "Candidates Hired", value: formatNum(dbStats?.selected), delta: "", up: true, icon: Target, tint: "from-teal-500/15 to-teal-500/0", navPath: "/superadmin/qualified-candidates" },
    { label: "Candidates Rejected", value: formatNum(dbStats?.rejected), delta: "", up: false, icon: XCircle, tint: "from-rose-500/15 to-rose-500/0", navPath: "/superadmin/rejected-candidates" },
    { label: "Expired Links", value: formatNum(dbStats?.expired), delta: "", up: false, icon: AlertTriangle, tint: "from-red-500/15 to-red-500/0", navPath: "/superadmin/dashboard" }
  ];

  const platformActivity = [
    { metric: "Live Monitored Sessions", value: ongoingMonitoredCount || 0 },
    { metric: "Online Candidates", value: ongoingLiveCount || 0 },
    { metric: "Completed Today", value: dbStats?.today || 0 },
    { metric: "Active Warnings", value: ongoingAlertCount || 0 },
    { metric: "Speaking Candidates", value: ongoingSpeakingCount || 0 },
    { metric: "Coding Sessions", value: ongoingCodingCount || 0 }
  ];

  const funnelData = (rawFunnelData?.length ? [...rawFunnelData] : [
    { name: "Total Interviews", value: dbStats?.total || 0, fill: "oklch(0.62 0.18 265)" },
    { name: "Pending", value: dbStats?.pending || 0, fill: "oklch(0.58 0.16 232)" },
    { name: "Completed", value: dbStats?.completed || 0, fill: "oklch(0.62 0.15 175)" },
    { name: "Hired", value: dbStats?.selected || 0, fill: "oklch(0.72 0.18 70)" }
  ]).sort((a, b) => b.value - a.value);

  const maxFunnelValue = Math.max(...funnelData.map(d => Number(d.value) || 0));

  // Real 7-day sparkline from backend chart_data
  const sparklineData = Array.isArray(dbStats?.chart_data) && dbStats.chart_data.length > 0
    ? dbStats.chart_data.map((v, i) => ({ date: dbStats.chart_labels?.[i] || `D${i + 1}`, v: v || 0 }))
    : Array.from({ length: 7 }, (_, i) => ({ date: `D${i + 1}`, v: 0 }));

  // Expired bar — use the 7-day chart data or a single actual expired count bar
  const expiredBarData = Array.isArray(dbStats?.chart_data) && dbStats.chart_data.length > 0
    ? dbStats.chart_data.map((_, i) => ({ v: 0 })) // placeholder shape; replace if backend exposes daily expired counts
    : [{ v: dbStats?.expired || 0 }];

  const completionRate = dbStats?.total ? ((dbStats?.completed / dbStats?.total) * 100).toFixed(1) : 0;
  const rejectionRate = dbStats?.completed ? ((dbStats?.rejected / dbStats?.completed) * 100).toFixed(1) : 0;
  const hireRate = dbStats?.completed ? ((dbStats?.selected / dbStats?.completed) * 100).toFixed(1) : 0;
  // avg_score from backend is on 0–100 scale; display as x/5.0
  const avgScore = dbStats?.avg_score ?? 0;
  const starRating = avgScore / 20;

  // Use the fill colors provided by the backend; fall back to a curated palette if missing
  const stageColors = ["#3b82f6", "#0ea5e9", "#0284c7", "#0d9488", "#10b981", "#22c55e", "#eab308", "#f59e0b"];

  let pipelineStages = (rawFunnelData?.length ? rawFunnelData.map((d, i) => ({
    stage: d.name || d.stage || `Stage ${i + 1}`,
    count: Number(d.value ?? d.count ?? 0),
    // Prefer the color sent by the backend (d.fill), fallback to local palette
    color: d.fill || stageColors[i % stageColors.length]
  })) : [
    { stage: "Applications Received", count: (parseInt(dbStats?.total) || 0), color: "#3b82f6" },
    { stage: "AI Resume Screening",   count: parseInt(dbStats?.total) || 0, color: "#0ea5e9" },
    { stage: "AI Voice Screening",    count: 0, color: "#0284c7" },
    { stage: "AI Interviews",         count: parseInt(dbStats?.completed) || 0, color: "#0d9488" },
    { stage: "Qualified Candidates",  count: parseInt(dbStats?.selected) || 0, color: "#10b981" },
    { stage: "Recruiter Review",      count: parseInt(dbStats?.selected) || 0, color: "#22c55e" },
    { stage: "Candidates Hired",      count: parseInt(dbStats?.selected) || 0, color: "#eab308" },
    { stage: "Offers Released",       count: parseInt(dbStats?.selected) || 0, color: "#f59e0b" },
  ]);


  const maxPipelineCount = Math.max(...pipelineStages.map(p => p.count), 1);
  const totalPipelineCount = pipelineStages[0]?.count || pipelineStages.reduce((acc, p) => acc + p.count, 0) || 1;

  return (
    <div className="space-y-6 bg-background rounded-3xl p-2 sm:p-4 -m-2 sm:-m-4 min-h-screen">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Monitor AI interviews, platform activity and system performance in real-time.
        </p>
      </div>

      {/* KPI Cards Grid */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-4">

        {/* 1 — Total AI Interviews */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.02 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-violet-400/0 group-hover:to-violet-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-violet-400/20 blur-[40px] rounded-full group-hover:bg-violet-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-violet-500/15 dark:bg-violet-500/25 border border-violet-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <Mic className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Total AI Interviews</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  <AnimatedNumber value={dbStats?.total || 0} />
                </div>
                <div className="text-right">
                  {dbStats?.this_week != null && dbStats?.total ? (
                    <div className="flex items-center justify-end text-emerald-500 text-[10px] font-bold">
                      <TrendingUp className="w-3 h-3 mr-0.5" /> {dbStats.this_week} this week
                    </div>
                  ) : (
                    <div className="text-[10px] text-slate-400">Loading…</div>
                  )}
                  <div className="text-[10px] text-slate-400">last 7 days</div>
                </div>
              </div>
              <div className="h-12 w-full mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={sparklineData}>
                    <Line type="monotone" dataKey="v" stroke="#8b5cf6" strokeWidth={2} dot={true} isAnimationActive={true} animationDuration={1500} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 flex items-center justify-end text-[11px]">
                <span className="text-indigo-500 font-medium cursor-pointer flex items-center hover:underline" onClick={() => { dispatch(setStatusFilter('all')); navigate('/superadmin/interviews'); }}>
                  View trend <ArrowRight className="w-3 h-3 ml-0.5" />
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 2 — Active Today */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.02 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-blue-400/0 group-hover:to-blue-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-blue-400/20 blur-[40px] rounded-full group-hover:bg-blue-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-500/15 dark:bg-blue-500/25 border border-blue-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Active Today</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  <AnimatedNumber value={dbStats?.today || 0} />
                </div>
                <div className="text-right">
                  <div className="flex items-center justify-end text-emerald-500 text-[10px] font-bold">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1 animate-pulse" /> Live
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Last updated: 5s ago</div>
                </div>
              </div>

              {/* Live Sessions Picker */}
              <div className="mt-3 relative" ref={livePickerRef}>
                <div className="flex items-center justify-end text-[11px]">
                  <span
                    className="text-blue-500 font-medium cursor-pointer flex items-center hover:underline"
                    onClick={async () => {
                        if (adminUser?.role !== 'master' && !userFeatures.includes('Live Results')) {
                          Swal.fire({
                            title: 'Feature Locked',
                            text: 'Upgrade your plan to access Live Results.',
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
                        if (showLivePicker) {
                          setShowLivePicker(false);
                          return;
                        }
                        setShowLivePicker(true);
                      setLivePickerLoading(true);
                      try {
                        await dispatch(loadLiveSessions(selectedAdminFilter));
                      } finally {
                        setLivePickerLoading(false);
                      }
                    }}
                  >
                    View live <ArrowRight className="w-3 h-3 ml-0.5" />
                  </span>
                </div>
                {showLivePicker && (
                  <>
                    <div
                      className="fixed inset-0 z-40 bg-transparent"
                      onClick={() => setShowLivePicker(false)}
                    />
                    <div className="absolute bottom-6 right-0 z-50 w-72 bg-white dark:bg-slate-800/95 backdrop-blur-xl border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden animate-fadeIn">
                    <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50/50">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">Live Sessions</span>
                      <button
                        className="text-slate-400 hover:text-slate-600 dark:text-slate-400 text-xs cursor-pointer bg-transparent border-none"
                        onClick={() => setShowLivePicker(false)}
                      >✕</button>
                    </div>
                    {livePickerLoading ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-400">
                        <div className="w-5 h-5 border-2 border-blue-300 border-t-blue-600 rounded-full animate-spin mx-auto mb-2" />
                        Fetching live sessions...
                      </div>
                    ) : (!liveSessions || liveSessions.length === 0) ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-400">
                        <div className="text-2xl mb-1">📡</div>
                        No active live sessions right now.
                      </div>
                    ) : (
                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-50/50">
                        {liveSessions.map((session, i) => (
                          <button
                            key={session.link_id || i}
                            className="w-full text-left px-3 py-2.5 hover:bg-blue-50/50 transition-colors cursor-pointer flex items-center justify-between gap-2 bg-transparent border-none"
                            onClick={() => {
                              setShowLivePicker(false);
                              if (handleOpenLiveStreamAction) {
                                handleOpenLiveStreamAction(session);
                              }
                            }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className={`w-2 h-2 rounded-full shrink-0 ${session.online ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'}`} />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  {session.candidate_name || 'Unknown Candidate'}
                                </div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  {session.interview_title || session.link_id}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {(session.proctoring_alerts || 0) > 0 && (
                                <span className="bg-rose-100 text-rose-600 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                  {session.proctoring_alerts} ⚠️
                                </span>
                              )}
                              <span className={`text-[10px] font-semibold ${session.online ? 'text-emerald-600' : 'text-slate-400'}`}>
                                {session.online ? 'Online' : 'Offline'}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
                )}
              </div>
            </div>
          </div>
        </motion.div>

        {/* 3 — Completed Interviews */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.03 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-emerald-400/0 group-hover:to-emerald-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-emerald-400/20 blur-[40px] rounded-full group-hover:bg-emerald-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/15 dark:bg-emerald-500/25 border border-emerald-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Completed Interviews</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  <AnimatedNumber value={dbStats?.completed || 0} />
                </div>
                <div className="text-right">
                  {renderTrend(dbStats?.completed_trend, true)}
                  <div className="text-[10px] text-slate-400">vs yesterday</div>
                </div>
              </div>
              <div className="mt-3 flex-1">
                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">Completion Rate</div>
                <Progress value={Number(completionRate)} className="h-2 bg-slate-100 dark:bg-slate-800/50" />
                <div className="text-[10px] text-slate-400 mt-1.5">{formatNum(dbStats?.completed) || 0} / {formatNum(dbStats?.total) || 0} completed</div>
              </div>
              <div className="mt-3 flex items-center justify-end text-[11px]">
                <span className="text-emerald-500 font-medium cursor-pointer flex items-center hover:underline" onClick={() => {
                  dispatch(setStatusFilter('completed'));
                  navigate('/superadmin/interviews');
                }}>
                  View details <ArrowRight className="w-3 h-3 ml-0.5" />
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 4 — Pending Interviews (dynamic) */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.03 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-amber-400/0 group-hover:to-amber-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-amber-400/20 blur-[40px] rounded-full group-hover:bg-amber-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/15 dark:bg-amber-500/25 border border-amber-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Pending Interviews</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  <AnimatedNumber value={dbStats?.pending || 0} />
                </div>
              </div>
              <div className="flex-1" />
              <div className="mt-3 flex items-center justify-end text-[11px]">
                <span className="text-amber-500 font-medium cursor-pointer flex items-center hover:underline" onClick={() => {
                  dispatch(setStatusFilter('pending'));
                  navigate('/superadmin/interviews');
                }}>
                  View details <ArrowRight className="w-3 h-3 ml-0.5" />
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 5 — Avg AI Score */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.04 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-fuchsia-400/0 group-hover:to-fuchsia-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-fuchsia-400/20 blur-[40px] rounded-full group-hover:bg-fuchsia-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-fuchsia-500/15 dark:bg-fuchsia-500/25 border border-fuchsia-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <Star className="w-4 h-4 text-fuchsia-600 dark:text-fuchsia-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Avg AI Score</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="flex items-baseline gap-1">
                  <div className="text-3xl font-bold text-slate-900 dark:text-white">
                    {avgScore > 0 ? <AnimatedNumber value={starRating} isDecimal={true} /> : '--'}
                  </div>
                  <div className="text-sm font-medium text-slate-400">/ 5.0</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-400">
                    {avgScore > 0 ? `${avgScore.toFixed(1)} / 100` : 'No scored sessions'}
                  </div>
                  <div className="text-[10px] text-slate-400">raw score</div>
                </div>
              </div>
              <div className="mt-3 flex-1">
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map(i => (
                    <Star key={i} className={`w-5 h-5 ${i <= Math.floor(starRating) ? 'fill-indigo-500 text-indigo-500' : (i - 0.5 <= starRating ? 'fill-indigo-300 text-indigo-300' : 'text-slate-200')}`} />
                  ))}
                </div>
                {avgScore > 0 && (
                  <div className="text-[10px] font-semibold text-indigo-500 mt-2">
                    {avgScore >= 70 ? 'Good Performance' : avgScore >= 50 ? 'Average Performance' : 'Needs Improvement'}
                  </div>
                )}
              </div>
              <div className="mt-3 flex items-center gap-2 text-[10px]">
                <div className="bg-slate-50 dark:bg-slate-900/50/50 px-2 py-1 rounded text-slate-500 dark:text-slate-400 font-medium flex-1 text-center">Avg Score: {avgScore > 0 ? `${avgScore.toFixed(1)}/100` : '--'}</div>
                <div className="bg-slate-50 dark:bg-slate-900/50/50 px-2 py-1 rounded text-slate-500 dark:text-slate-400 font-medium flex-1 text-center">Total Rated: {formatNum(dbStats?.completed) || 0}</div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 6 — Candidates Hired */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.04 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-teal-400/0 group-hover:to-teal-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-teal-400/20 blur-[40px] rounded-full group-hover:bg-teal-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-teal-500/15 dark:bg-teal-500/25 border border-teal-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <Target className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Candidates Hired</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  <AnimatedNumber value={dbStats?.selected || 0} />
                </div>
                <div className="text-right">
                  {renderTrend(dbStats?.selected_trend, true)}
                  <div className="text-[10px] text-slate-400">vs yesterday</div>
                </div>
              </div>
              <div className="mt-3 flex-1 flex items-center gap-4">
                <div className="relative w-12 h-12">
                  <PieChart width={48} height={48}>
                    <Pie data={[{ value: Number(hireRate) || 3.7 }, { value: 100 - (Number(hireRate) || 3.7) }]} innerRadius={18} outerRadius={24} dataKey="value" startAngle={90} endAngle={-270} stroke="none" isAnimationActive={true} animationDuration={1000}>
                      <Cell fill="#14b8a6" />
                      <Cell fill="#f1f5f9" />
                    </Pie>
                  </PieChart>
                  <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-slate-700 dark:text-slate-200">
                    {hireRate}%
                  </div>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-end text-[11px]">
                <span className="text-teal-500 font-medium cursor-pointer flex items-center hover:underline" onClick={() => navigate('/superadmin/qualified-candidates')}>
                  View details <ArrowRight className="w-3 h-3 ml-0.5" />
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 7 — Candidates Rejected */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.04 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-rose-400/0 group-hover:to-rose-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-rose-400/20 blur-[40px] rounded-full group-hover:bg-rose-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-rose-500/15 dark:bg-rose-500/25 border border-rose-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Candidates Rejected</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  <AnimatedNumber value={dbStats?.rejected || 0} />
                </div>
                <div className="text-right">
                  {renderTrend(dbStats?.rejected_trend, false)}
                  <div className="text-[10px] text-slate-400">vs yesterday</div>
                </div>
              </div>
              <div className="mt-3 flex-1 flex items-center gap-4">
                <div className="relative w-12 h-12">
                  <PieChart width={48} height={48}>
                    <Pie data={[{ value: Number(rejectionRate) || 0.9 }, { value: 100 - (Number(rejectionRate) || 0.9) }]} innerRadius={18} outerRadius={24} dataKey="value" startAngle={90} endAngle={-270} stroke="none" isAnimationActive={true} animationDuration={1000}>
                      <Cell fill="#f43f5e" />
                      <Cell fill="#f1f5f9" />
                    </Pie>
                  </PieChart>
                  <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-slate-700 dark:text-slate-200">
                    {rejectionRate}%
                  </div>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-end text-[11px]">
                <span className="text-rose-500 font-medium cursor-pointer flex items-center hover:underline" onClick={() => navigate('/superadmin/rejected-candidates')}>
                  View details <ArrowRight className="w-3 h-3 ml-0.5" />
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 8 — Expired Links */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut", delay: 0.04 }}
          whileHover={{ y: -4 }}
          className="relative group rounded-2xl"
        >
          <div className="absolute -inset-0.5 bg-gradient-to-br from-transparent to-rose-400/0 group-hover:to-rose-400/10 rounded-2xl blur-md transition-all duration-300 z-0" />
          <div className="relative z-10 bg-card border border-border shadow-sm group-hover:shadow-md rounded-2xl overflow-hidden flex flex-col justify-between h-full transition-all duration-500">
            <div className="absolute -bottom-6 -right-6 w-32 h-32 bg-rose-400/20 blur-[40px] rounded-full group-hover:bg-rose-400/40 group-hover:scale-110 transition-all duration-500" />
            <div className="p-4 flex flex-col h-full relative z-10">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-rose-500/15 dark:bg-rose-500/25 border border-rose-400/30 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Expired Links</span>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  <AnimatedNumber value={dbStats?.expired || 0} />
                </div>
                <div className="text-right">
                  {renderTrend(dbStats?.expired_trend, false)}
                  <div className="text-[10px] text-slate-400">vs yesterday</div>
                </div>
              </div>
              <div className="mt-3 flex-1"></div>
              <div className="mt-4 flex items-center justify-end text-[11px]">
                <span className="text-rose-500 font-medium cursor-pointer flex items-center hover:underline" onClick={() => {
                  dispatch(setStatusFilter('expired'));
                  navigate('/superadmin/interviews');
                }}>
                  Manage <ArrowRight className="w-3 h-3 ml-0.5" />
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* Platform Activity */}
      <Card className="bg-white dark:bg-slate-800/60 text-slate-900 dark:text-white border-slate-200 dark:border-slate-700 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Platform Activity</CardTitle>
          <CardDescription>Real-time candidate engagement across the platform.</CardDescription>
        </CardHeader>
        <div className="px-6 pb-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {platformActivity.map((a) => (
              <div key={a.metric} className="rounded-lg border bg-white dark:bg-slate-800/60 text-slate-900 dark:text-white border-slate-200 dark:border-slate-700 p-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">{a.metric}</div>
                <div className="mt-1 text-xl font-semibold">{formatNum(a.value)}</div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Candidate Recruitment Pipeline */}
        <Card className="lg:col-span-2 bg-card border border-border text-foreground dark:bg-slate-800/60 dark:border-slate-700 dark:text-white shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-bold text-slate-900 dark:text-white">Candidate Recruitment Pipeline</CardTitle>
                <CardDescription className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Stage-by-stage volume and conversion tracking across candidate pipeline.</CardDescription>
              </div>
              <Badge variant="outline" className="text-xs font-semibold border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">Live Conversion</Badge>
            </div>
          </CardHeader>

          <div className="px-6 pb-6 space-y-6">

            {/* Stage Cards — Animated, Clickable, Dynamic */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {pipelineStages.map((p, i) => (
                <motion.div
                  key={p.stage || i}
                  onClick={() => handlePipelineStageClick(p.stage)}
                  whileHover={{ scale: 1.04, y: -3 }}
                  whileTap={{ scale: 0.97 }}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, delay: i * 0.04, ease: 'easeOut' }}
                  className="pipeline-stage-card rounded-xl p-3.5 text-white text-center shadow-md flex flex-col items-center justify-between min-h-[108px] w-full cursor-pointer border border-white/30 dark:border-white/40 ring-1 ring-black/10 dark:ring-white/20 relative overflow-hidden"
                  style={{ backgroundColor: p.color }}
                >
                  {/* subtle shimmer overlay */}
                  <div className="absolute inset-0 bg-gradient-to-b from-white/10 to-transparent pointer-events-none" />
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-white bg-black/30 px-2.5 py-0.5 rounded-md inline-block border border-white/20 z-10">
                    Stage {i + 1}
                  </div>
                  <div className="my-1 text-2xl font-black text-white drop-shadow z-10">
                    <AnimatedNumber value={p.count} />
                  </div>
                  <div className="text-[11px] font-bold text-white/95 truncate max-w-full px-1 z-10">
                    {p.stage}
                  </div>
                </motion.div>
              ))}
            </div>

            {/* Minimalist Donut Chart */}
            <div className="pt-6 border-t border-slate-200 dark:border-slate-700/80 w-full flex justify-center items-center h-[350px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pipelineStages.filter(p => p.count > 0)}
                    cx="50%"
                    cy="50%"
                    innerRadius={90}
                    outerRadius={140}
                    labelLine={false}
                    label={({ cx, cy, midAngle, innerRadius, outerRadius, percent, name }) => {
                      if (percent < 0.02) return null; // Hide labels for very small slices
                      const RADIAN = Math.PI / 180;
                      
                      // Calculate position for the percentage (centered inside the donut ring)
                      const ringRadius = innerRadius + (outerRadius - innerRadius) * 0.5;
                      const xInside = cx + ringRadius * Math.cos(-midAngle * RADIAN);
                      const yInside = cy + ringRadius * Math.sin(-midAngle * RADIAN);
                      
                      // Calculate position for the Stage Name (floating just outside the donut ring)
                      const textRadius = outerRadius + 20;
                      const xOutside = cx + textRadius * Math.cos(-midAngle * RADIAN);
                      const yOutside = cy + textRadius * Math.sin(-midAngle * RADIAN);
                      
                      // Align text left or right depending on which side of the circle it falls on
                      const textAnchor = xOutside > cx ? 'start' : 'end';
                      
                      return (
                        <g>
                          {/* Inner Percentage */}
                          <text x={xInside} y={yInside} fill="white" textAnchor="middle" dominantBaseline="central" fontSize="14" fontWeight="bold">
                            {`${(percent * 100).toFixed(0)}%`}
                          </text>
                          {/* Outer Stage Name */}
                          <text x={xOutside} y={yOutside} fill="#64748b" textAnchor={textAnchor} dominantBaseline="central" fontSize="12" fontWeight="600" className="dark:fill-slate-400">
                            {name}
                          </text>
                        </g>
                      );
                    }}
                    dataKey="count"
                    nameKey="stage"
                    stroke="none"
                  >
                    {pipelineStages.filter(p => p.count > 0).map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RTooltip 
                    formatter={(value, name) => [`${formatNum(value)} candidates`, name]}
                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

          </div>
        </Card>

        {/* Platform Analytics */}
        {analyticsData && analyticsData.length > 0 && (
          <Card className="lg:col-span-1 bg-white dark:bg-slate-800/60 text-slate-900 dark:text-white border-slate-200 dark:border-slate-700 shadow-sm flex flex-col">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base">AI Platform Analytics</CardTitle>
                  <CardDescription>Key business metrics.</CardDescription>
                </div>
                {avgTimeToHire !== null && (
                  <Badge variant="outline" className="bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700">
                    <Clock className="w-3 h-3 mr-1" />
                    Avg Time to Hire: {avgTimeToHire} days
                  </Badge>
                )}
              </div>
            </CardHeader>
            <div className="px-6 pb-6 flex-1">
              <div className="flex flex-col gap-6">
                {analyticsData.map((item, i) => (
                  <div key={i} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-500 dark:text-slate-400">{item.label}</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{item.value}%</span>
                    </div>
                    <Progress value={item.value} className="h-2 bg-blue-50 [&>div]:bg-blue-400" />
                  </div>
                ))}
              </div>
            </div>
          </Card>
        )}
      </div>

      {/* Live Interview Sessions */}
      <Card className="bg-white dark:bg-slate-800/60 text-slate-900 dark:text-white border-slate-200 dark:border-slate-700 shadow-sm">
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Live Interview Sessions</CardTitle>
            <CardDescription>Active and recently monitored candidate sessions.</CardDescription>
          </div>
          {handleOpenMultiLiveStreamAction && liveSessions?.some(s => s.online) && (
            <button
              onClick={() => handleOpenMultiLiveStreamAction()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors cursor-pointer shadow-sm border-none"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Open Multi-Stream Grid ({liveSessions.filter(s => s.online).length})
            </button>
          )}
        </CardHeader>
        <div className="px-6 pb-6 overflow-x-auto">
          {(!liveSessions || liveSessions.length === 0) ? (
            <div className="text-center py-8 text-sm text-slate-500 dark:text-slate-400">
              No live interview sessions currently active.
            </div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  <th className="py-3 font-medium whitespace-nowrap">Candidate</th>
                  <th className="py-3 font-medium whitespace-nowrap">Interview</th>
                  <th className="py-3 font-medium text-center whitespace-nowrap">Status</th>
                  <th className="py-3 font-medium text-center whitespace-nowrap">Progress</th>
                  <th className="py-3 font-medium text-center whitespace-nowrap">Alerts</th>
                  <th className="py-3 font-medium text-center whitespace-nowrap">Audio Level</th>
                  <th className="py-3 font-medium text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody>
                {liveSessions.map((session, i) => (
                  <tr key={session.link_id || i} className="border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:bg-slate-900/50 dark:hover:bg-slate-700">
                    <td className="py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">{session.candidate_name || 'Unknown Candidate'}</td>
                    <td className="py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{session.interview_title || session.link_id}</td>
                    <td className="py-3 text-center whitespace-nowrap">
                      <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${session.online ? 'bg-slate-900 text-white' : 'bg-slate-900 text-white'}`}>
                        {session.online ? 'Online' : 'Offline'}
                      </span>
                    </td>
                    <td className="py-3 text-center text-slate-400 text-xs font-medium whitespace-nowrap">N/A</td>
                    <td className="py-3 text-center text-slate-700 dark:text-slate-200 font-medium whitespace-nowrap">{session.proctoring_alerts || 0}</td>
                    <td className="py-3 text-center whitespace-nowrap">
                      <div className="w-12 h-1.5 bg-blue-50 rounded-full mx-auto overflow-hidden">
                        <div className="h-full bg-blue-300 rounded-full" style={{ width: `${Math.min(100, (session.audio_level || 0) * 10)}%` }} />
                      </div>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <button
                        onClick={() => handleOpenLiveStreamAction && handleOpenLiveStreamAction(session)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:bg-slate-900/50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> Monitor
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* Candidates Table */}
      <Card className="bg-white dark:bg-slate-800/60 text-slate-900 dark:text-white border-slate-200 dark:border-slate-700 shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Candidates</CardTitle>
          <CardDescription>Latest candidates evaluated by the AI.</CardDescription>
        </CardHeader>
        <div className="px-6 pb-6">
          <CandidateFilters
            searchTerm={searchTerm}
            setSearchTerm={(val) => dispatch(setSearchTerm(val))}
            startDate={startDate}
            setStartDate={(val) => dispatch(setStartDate(val))}
            endDate={endDate}
            setEndDate={(val) => dispatch(setEndDate(val))}
            statusFilter={statusFilter}
            setStatusFilter={(val) => dispatch(setStatusFilter(val))}
            adminFilter={adminFilter}
            setAdminFilter={(val) => dispatch(setAdminFilter(val))}
            pipelineFilter={pipelineFilter}
            setPipelineFilter={(val) => dispatch(setPipelineFilter(val))}
            positionFilter={positionFilter}
            setPositionFilter={(val) => dispatch(setPositionFilter(val))}
            sortBy={sortBy}
            setSortBy={(val) => dispatch(setSortBy(val))}
            handleExportExcel={() => dispatch(handleSuperAdminExportExcel(paginatedCandidates))}
            selectedIds={selectedIds}
            handleBulkDelete={() => dispatch(handleSuperAdminBulkDelete(selectedIds))}
            allCandidates={allCandidates}
            adminsList={adminsList}
          />
          <CandidateTable
            paginatedCandidates={paginatedCandidates}
            selectedIds={selectedIds}
            setSelectedIds={(ids) => dispatch(setSelectedIds(ids))}
            getComputedStatus={getComputedStatus}
            handleOpenScorecard={(c) => setSelectedCandidate(c)}
            handleDeleteSession={(id) => {
              if (!confirm("Are you sure you want to delete this candidate's interview session? This cannot be undone.")) return;
              dispatch(handleDeleteSession(id));
            }}
            loadDashboardData={() => dispatch(loadSuperAdminDashboard(selectedAdminFilter))}
            API_BASE_URL={API_BASE_URL}
            totalPages={totalPages}
            startIndex={startIndex}
            endIndex={endIndex}
            totalItems={totalItems}
            currentPage={currentPage}
            setCurrentPage={(page) => dispatch(setCurrentPage(page))}
          />
        </div>
      </Card>

      {selectedCandidate?.id?.startsWith('ai_call_omni_') ? (
        <CallDetailsModal
          isOpen={!!selectedCandidate}
          onClose={() => setSelectedCandidate(null)}
          callId={selectedCandidate.id.replace('ai_call_omni_', '')}
          API_BASE_URL={API_BASE_URL}
          token={token}
        />
      ) : (
        <CandidateDialog
          candidate={selectedCandidate}
          open={!!selectedCandidate}
          onOpenChange={(v) => {
            if (!v) setSelectedCandidate(null);
          }}
          onStatusUpdate={() => {
            dispatch(loadSuperAdminDashboard(selectedAdminFilter));
          }}
        />
      )}
    </div>
  );
}
