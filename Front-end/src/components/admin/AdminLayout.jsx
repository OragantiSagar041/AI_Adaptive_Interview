import Swal from 'sweetalert2';
import React, { useState, useEffect, useRef } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import { useNavigate, useLocation, NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  CheckCircle,
  XCircle,
  Plus,
  Settings,
  LogOut,
  Radio,
  Briefcase,
  MessageSquare,
  Zap,
  Bell,
  Coins,
  CreditCard,
  UserCheck,
  AlertCircle,
  ClipboardList,
  Palette,
  ChevronDown,
  User,
  PanelLeft
} from 'lucide-react'
import logoImage from '../../assets/logo.png'
import AdminCopilot from './copilot/AdminCopilot'
import ThemeToggle from '../ThemeToggle'
import { useTheme } from '../../context/ThemeContext'
import { getNotifications, markNotificationAsRead, markAllNotificationsAsRead } from '../../utils/api'
import { setLiveResultsModalOpen } from '../../store/slices/interviewSlice'
import { loadLiveSessions, updateLiveSnapshot } from '../../store/slices/dashboardSlice'
import { updateAdminUser } from '../../store/slices/authSlice'
import {
  SidebarProvider,
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarTrigger
} from '../ui/sidebar'

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '')
  const bigint = parseInt(h, 16)
  const r = (bigint >> 16) & 255
  const g = (bigint >> 8) & 255
  const b = bigint & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export default function AdminLayout({
  role,
  activeTab,
  adminUser,
  onLogout,
  onAddCredits,
  onTabChange,
  children
}) {
  const navigate = useNavigate()
  const dispatch = useDispatch()
  const location = useLocation()
  
  const token = useSelector(state => state.auth.token)
  const API_BASE_URL = useSelector(state => state.auth.API_BASE_URL)
  const userName = adminUser?.name || adminUser?.username || 'Admin'

  const [notifications, setNotifications] = useState([])
  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)
  const notifRef = useRef(null)
  const themeRef = useRef(null)
  const profileRef = useRef(null)

  // Close popovers and dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (themeRef.current && !themeRef.current.contains(event.target)) {
        setThemeOpen(false)
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifDropdownOpen(false)
      }
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const fetchNotifications = async () => {
    try {
      const res = await getNotifications()
      if (res && res.status === 'success') {
        setNotifications(res.data || [])
      }
    } catch (err) {
      console.error(err)
    }
  }



  useEffect(() => {
    if (token) {
      fetchNotifications()
      const interval = setInterval(fetchNotifications, 30000)
      return () => clearInterval(interval)
    }
  }, [token])

  // Real-time WebSocket synchronization
  useEffect(() => {
    if (!token || !API_BASE_URL) return

    const wsUrl = API_BASE_URL.replace(/^http/, 'ws') + `/ws/dashboard?token=${encodeURIComponent(token)}`
    const ws = new WebSocket(wsUrl)

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        if (data.type === 'live_snapshot') {
          dispatch(updateLiveSnapshot(data))
        } else if (data.type === 'profile_update') {
          const currentAdminId = adminUser?.admin_id || adminUser?.id || adminUser?._id
          if (data.admin_id === currentAdminId) {
            const { admin_id, company_id, type, ...fieldsToUpdate } = data
            dispatch(updateAdminUser(fieldsToUpdate))
          }
          // Dispatch custom event so any active admin components can update
          window.dispatchEvent(new CustomEvent('admin_profile_updated', { detail: data }))
        }
      } catch (err) {
        console.error('Error parsing admin ws message:', err)
      }
    }

    return () => {
      ws.close()
    }
  }, [dispatch, token, API_BASE_URL, adminUser])

  const needsLiveSessionsRefresh = useSelector(state => state.dashboard.needsLiveSessionsRefresh)
  useEffect(() => {
    if (!token || !needsLiveSessionsRefresh) return
    const timer = setTimeout(() => {
      dispatch(loadLiveSessions())
    }, 800)
    return () => clearTimeout(timer)
  }, [dispatch, token, needsLiveSessionsRefresh])

  useEffect(() => {
    function handleClickOutside(event) {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifDropdownOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [])

  // Lock document-level scroll so only the inner <main> scrolls, not the page
  useEffect(() => {
    document.documentElement.classList.add('admin-layout')
    return () => {
      document.documentElement.classList.remove('admin-layout')
    }
  }, [])

  const handleMarkRead = async (id) => {
    try {
      const res = await markNotificationAsRead(id)
      if (res && res.status === 'success') {
        setNotifications(prev =>
          prev.map(n => n.id === id ? { ...n, read: true } : n)
        )
      }
    } catch (err) {
      console.error(err)
    }
  }

  const handleMarkAllRead = async () => {
    try {
      const res = await markAllNotificationsAsRead()
      if (res && res.status === 'success') {
        setNotifications(prev => prev.map(n => ({ ...n, read: true })))
      }
    } catch (err) {
      console.error(err)
    }
  }

  const unreadCount = notifications.filter(n => !n.read).length

  const getNotifIcon = (type) => {
    switch (type) {
      case 'credits':
        return <CreditCard size={12} className="text-emerald-500" />
      case 'candidate':
        return <UserCheck size={12} className="text-indigo-500" />
      case 'system':
      default:
        return <AlertCircle size={12} className="text-amber-500" />
    }
  }

  const formatRelativeTime = (isoString) => {
    if (!isoString) return 'Just now'
    try {
      const date = new Date(isoString)
      const now = new Date()
      const diffMs = now - date
      const diffMins = Math.floor(diffMs / 60000)
      const diffHours = Math.floor(diffMins / 60)
      const diffDays = Math.floor(diffHours / 24)

      if (diffMins < 1) return 'Just now'
      if (diffMins < 60) return `${diffMins}m ago`
      if (diffHours < 24) return `${diffHours}h ago`
      if (diffDays === 1) return 'Yesterday'
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    } catch (e) {
      return isoString
    }
  }

  const baseNavItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, path: '/admin/dashboard' },
    { id: 'interviews', label: 'Interviews', icon: ClipboardList, path: '/admin/interviews' },
    { id: 'qualified', label: 'Qualified Candidates', icon: CheckCircle, path: '/admin/qualified-candidates' },
    { id: 'rejected', label: 'Rejected Candidates', icon: XCircle, path: '/admin/rejected-candidates' },
    { id: 'create', label: 'Create Interview', icon: Plus, path: '/admin/create-interview' },
    { id: 'ai-calling', label: 'AI Calling Agent', icon: Radio, path: '/admin/ai-calling' },

    { id: 'jobs', label: 'Jobs', icon: Briefcase, path: '/admin/jobs' },
  ]
  const userFeatures = adminUser?.plan_features || [];
  const navItems = baseNavItems;
  const currentNavItem = baseNavItems.find(item => location.pathname.startsWith(item.path));
  const isCurrentPageLocked = currentNavItem && currentNavItem.id !== 'dashboard' && currentNavItem.id !== 'settings' && userFeatures.length > 0 && !userFeatures.includes(currentNavItem.label);

  const { theme } = useTheme()
  const isDark = theme === 'dark'

  const layoutConfig = adminUser?.layout_config;
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  return (
    <SidebarProvider>
    <div className="h-screen text-slate-900 dark:text-slate-100 flex font-sans w-full overflow-hidden relative bg-slate-50 dark:bg-slate-950">
      {/* Sidebar (Vertical Layout) */}
      {layoutConfig?.layout_type !== "navbar" && (
        <Sidebar
          className="border-r border-border overflow-hidden bg-sidebar"
          collapsible="icon"
        >
          <SidebarHeader className="h-16 px-6 py-0 flex items-center justify-center shrink-0 border-b border-border transition-colors group-data-[collapsible=icon]:px-2">
            <div className="flex items-center gap-3 w-full overflow-hidden group-data-[collapsible=icon]:justify-center">
              <div
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white p-1 cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)' }}
              >
                {layoutConfig?.navbar_logo ? (
                  <img src={layoutConfig.navbar_logo} alt="Logo" className="h-full w-auto object-contain" />
                ) : layoutConfig?.favicon ? (
                  <img src={layoutConfig.favicon} alt="Logo" className="h-full w-full object-contain" />
                ) : (
                  <Zap className="h-5 w-5 text-white fill-white/20" />
                )}
              </div>
              <div className="leading-tight group-data-[collapsible=icon]:hidden truncate">
                <div className="text-base font-extrabold text-foreground truncate" title={adminUser?.company_name || 'HireIQ'}>
                  {adminUser?.company_name || 'HireIQ'}
                </div>
                <div className="text-[11px] font-semibold text-primary">Recruiter</div>
              </div>
            </div>
          </SidebarHeader>

          <SidebarContent className="p-3">
            <SidebarGroup className="p-0">
              <SidebarGroupContent>
                <SidebarMenu>
                  {navItems.map((item) => {
                    const isActive = location.pathname.startsWith(item.path)
                    const isLocked = item.id !== 'dashboard' && item.id !== 'settings' && userFeatures.length > 0 && !userFeatures.includes(item.label)
                    return (
                      <SidebarMenuItem key={item.id}>
                        {isLocked ? (
                          <div
                            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium opacity-50 cursor-not-allowed text-slate-500 dark:text-slate-500 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
                            onClick={() => Swal.fire({ title: 'Feature Locked', text: `Please contact your administrator to upgrade your plan to access ${item.label}.`, icon: 'info', confirmButtonColor: '#6366f1', confirmButtonText: 'Okay' })}
                          >
                            {item.icon ? <item.icon size={18} className="shrink-0" /> : <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60 shrink-0" />}
                            <span className="truncate group-data-[collapsible=icon]:hidden flex items-center justify-between w-full">
                              {item.label} <i className="fas fa-lock text-[10px] ml-2 opacity-60"></i>
                            </span>
                          </div>
                        ) : (
                          <NavLink
                            to={item.path}
                            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 ${isActive
                              ? '!bg-indigo-600 !text-white font-semibold shadow-md shadow-indigo-500/20'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {item.icon ? <item.icon size={18} className={`shrink-0 ${isActive ? '!text-white' : ''}`} /> : <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-white' : 'bg-current opacity-60'} shrink-0`} />}
                            <span className={`truncate group-data-[collapsible=icon]:hidden ${isActive ? '!text-white font-semibold' : ''}`}>{item.label}</span>
                          </NavLink>
                        )}
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          <SidebarFooter className="p-3 border-t border-border space-y-0.5 shrink-0 transition-colors">
            <button
              onClick={() => dispatch(setLiveResultsModalOpen(true))}
              className="flex items-center gap-3 w-full rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white !bg-transparent !border-none !shadow-none cursor-pointer text-left group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
            >
              <Radio size={18} className="shrink-0" />
              <span className="group-data-[collapsible=icon]:hidden truncate">Live Results</span>
            </button>
            <button
              onClick={onAddCredits}
              className="flex items-center gap-3 w-full rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white !bg-transparent !border-none !shadow-none cursor-pointer text-left group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
            >
              <Coins size={18} className="shrink-0" />
              <span className="group-data-[collapsible=icon]:hidden truncate">Request Credits</span>
            </button>
          </SidebarFooter>
        </Sidebar>
      )}

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden relative z-10">
        {/* Top Header Section */}
        <div className="sticky top-0 z-30 flex flex-col bg-white/70 dark:bg-slate-900/80 backdrop-blur-xl shadow-sm shrink-0 border-b border-slate-200/60 dark:border-slate-800">

          <header className="flex items-center justify-between px-6 h-16 w-full">
            {/* Left Side: Brand & Toggles */}
            <div className="flex items-center gap-6">
              {layoutConfig?.layout_type !== "navbar" && (
                <SidebarTrigger className="-ml-2 md:mr-2 p-2 rounded-xl text-foreground hover:text-indigo-500 bg-secondary border border-border transition-colors cursor-pointer shrink-0" />
              )}

              {/* If Navbar mode, show logo in the top bar */}
              {layoutConfig?.layout_type === "navbar" && (
                <div className="flex items-center gap-3 border-r border-border pr-6 mr-2">
                  <div
                    className="grid h-9 w-9 place-items-center rounded-xl text-white p-1 cursor-pointer"
                    style={{
                      background: 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)'
                    }}
                  >
                    {layoutConfig?.navbar_logo ? (
                      <img src={layoutConfig.navbar_logo} alt="Logo" className="h-full w-auto object-contain" />
                    ) : layoutConfig?.favicon ? (
                      <img src={layoutConfig.favicon} alt="Logo" className="h-full w-full object-contain" />
                    ) : (
                      <Zap className="h-5 w-5 text-white fill-white/20" />
                    )}
                  </div>
                  <div className="leading-tight hidden sm:block truncate max-w-[150px]">
                    <div className="text-base font-extrabold text-foreground truncate" title={adminUser?.company_name || 'HireIQ'}>
                      {adminUser?.company_name || 'HireIQ'}
                    </div>
                    <div className="text-[11px] font-semibold text-primary">Recruiter</div>
                  </div>
                </div>
              )}

              <h2 className="text-[17px] font-bold text-slate-800 hidden md:block">Recruiter Management</h2>
              {/* Credits Badge */}
              <div className="hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 bg-cyan-100 dark:bg-cyan-950/80 border border-cyan-300 dark:border-cyan-500/60 text-cyan-900 dark:text-cyan-200 rounded-full text-xs font-black shadow-xs">
                <span className="text-[10px]">🔗</span>
                {adminUser?.credits ?? 0} credits left
              </div>
            </div>

            {/* Right Side: Theme Toggle, Notifications & User Profile */}
            <div className="flex items-center gap-4">
              <ThemeToggle />

              {/* Notification Bell */}
              <div ref={notifRef} className="relative">
                <button
                  onClick={() => setNotifDropdownOpen(!notifDropdownOpen)}
                  className="relative p-2.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-full transition-all cursor-pointer flex items-center justify-center"
                  title="Notifications"
                >
                  <Bell size={18} className="text-slate-600 dark:text-slate-300" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-sky-500 text-white font-extrabold text-[9px] min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifDropdownOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setNotifDropdownOpen(false)} />
                    <div className="absolute right-0 mt-3 w-80 bg-popover border border-border rounded-2xl py-2 z-50">
                      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-100 dark:border-slate-700">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 font-sans">Recent Notifications</span>
                        {unreadCount > 0 && (
                          <button
                            onClick={handleMarkAllRead}
                            className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer border-none bg-transparent"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>

                      <div className="max-h-64 overflow-y-auto divide-y divide-slate-50 dark:divide-slate-700/50">
                        {notifications.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400 font-sans">No notifications</div>
                        ) : (
                          notifications.slice(0, 5).map(n => (
                            <div
                              key={n.id}
                              onClick={() => {
                                if (!n.read) handleMarkRead(n.id)
                                setNotifDropdownOpen(false)
                                navigate('/admin/notifications')
                              }}
                              className={`p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors flex gap-2.5 items-start ${!n.read ? 'bg-indigo-50/30 dark:bg-indigo-900/20' : ''}`}
                            >
                              <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 flex-shrink-0 mt-0.5">
                                {getNotifIcon(n.type)}
                              </div>
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-1.5 justify-between">
                                  <span className={`text-xs font-bold truncate block ${!n.read ? 'text-slate-800 dark:text-slate-100' : 'text-slate-600 dark:text-slate-300'}`}>{n.title}</span>
                                  {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 shrink-0" />}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal line-clamp-2 font-sans">{n.message}</p>
                                <span className="text-[9px] text-slate-400 block pt-0.5 font-sans">{formatRelativeTime(n.created_at)}</span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="border-t border-slate-100 dark:border-slate-700 px-4 pt-2 pb-1 text-center">
                        <NavLink
                          to="/admin/notifications"
                          onClick={() => setNotifDropdownOpen(false)}
                          className="text-[11px] font-bold text-indigo-600 hover:underline no-underline block py-1 font-sans"
                        >
                          View All Notifications
                        </NavLink>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Profile Dropdown */}
              <div ref={profileRef} className="relative">
                <button
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex items-center gap-2 p-1.5 px-2 hover:bg-slate-50 dark:hover:bg-slate-800/80 rounded-xl transition-all cursor-pointer border border-slate-200/60 dark:border-slate-700/60 bg-white dark:bg-slate-900/50"
                >
                  <img
                    src={adminUser?.profile_image || adminUser?.avatar || "https://ui-avatars.com/api/?name=Recruiter&background=random"}
                    alt="Avatar"
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(adminUser?.name || 'Recruiter')}&background=random`;
                    }}
                  />
                  <div className="text-left hidden sm:block">
                    <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 leading-none">
                      {adminUser?.name || 'Recruiter'}
                    </div>
                    <span className="text-[10px] text-slate-400 font-medium">Recruiter</span>
                  </div>
                  <ChevronDown size={14} className="text-slate-400 ml-1" />
                </button>

                {dropdownOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setDropdownOpen(false)} />
                    <div className="absolute right-0 mt-2 w-48 bg-popover border border-border rounded-xl py-1.5 z-50">
                      <NavLink
                        to="/admin/profile-settings"
                        onClick={() => setDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 no-underline"
                      >
                        <User size={15} /> My Profile
                      </NavLink>

                      <hr className="border-slate-100 dark:border-slate-700 my-1" />
                      <button
                        onClick={() => {
                          setDropdownOpen(false);
                          if (onLogout) onLogout();
                        }}
                        className="w-full text-left flex items-center gap-2.5 px-4 py-2 text-sm text-red-600 hover:bg-red-50 hover:text-red-700 font-medium cursor-pointer border-none bg-transparent"
                      >
                        <LogOut size={15} /> Logout
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </header>

          {/* Horizontal Navbar (Navbar Layout) */}
          {layoutConfig?.layout_type === "navbar" && (
            <div
              className="flex items-center gap-1 px-6 h-14 border-t border-border overflow-x-auto hide-scrollbar bg-background"
            >
              {navItems.map((item) => {
                const isLocked = item.id !== 'dashboard' && item.id !== 'settings' && userFeatures.length > 0 && !userFeatures.includes(item.label);
                
                if (isLocked) {
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200 whitespace-nowrap shrink-0 opacity-50 cursor-not-allowed text-slate-500 dark:text-slate-500"
                      onClick={() => {
                        Swal.fire({
                          title: 'Feature Locked',
                          text: `Please contact your administrator to upgrade your plan to access ${item.label}.`,
                          icon: 'info',
                          confirmButtonColor: '#6366f1',
                          confirmButtonText: 'Okay'
                        });
                      }}
                    >
                      {item.icon && <item.icon size={15} className="shrink-0" />}
                      <span>{item.label}</span>
                      <i className="fas fa-lock text-[10px] ml-1 opacity-60"></i>
                    </div>
                  );
                }

                return (
                  <NavLink
                    key={item.id}
                    to={item.path}
                    className={({ isActive }) =>
                      `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200 whitespace-nowrap shrink-0 ${isActive
                        ? 'bg-indigo-600 text-white font-semibold shadow-md shadow-indigo-500/20'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-slate-800/80 hover:text-indigo-600 dark:hover:text-indigo-400'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {item.icon && <item.icon size={15} className={`shrink-0 ${isActive ? '!text-white text-white' : ''}`} />}
                        <span>{item.label}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
              <div className="ml-auto flex items-center gap-2 pl-4 border-l border-slate-200/50">
                <button
                  onClick={() => dispatch(setLiveResultsModalOpen(true))}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 whitespace-nowrap shrink-0"
                >
                  <Radio size={15} />
                  Live Results
                </button>
                <button
                  onClick={onAddCredits}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 whitespace-nowrap shrink-0"
                >
                  <Coins size={15} />
                  Request Credits
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto bg-background/60 relative p-4 lg:p-8">
          {isCurrentPageLocked ? (
            <div className="flex flex-col items-center justify-center h-[70vh] text-center">
              <div className="bg-slate-100 dark:bg-slate-800 p-6 rounded-full mb-6">
                <i className="fas fa-lock text-5xl text-slate-400 dark:text-slate-500"></i>
              </div>
              <h2 className="text-2xl font-bold text-slate-800 dark:text-white mb-3">Access Denied</h2>
              <p className="text-slate-500 dark:text-slate-400 max-w-md mb-8">
                The <strong>{currentNavItem?.label}</strong> feature is not included in your current plan. Please contact your administrator to upgrade your plan.
              </p>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Global Admin Copilot */}
      <AdminCopilot />
    </div>
    </SidebarProvider>
  )
}