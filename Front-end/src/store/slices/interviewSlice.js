import { createSlice, createAsyncThunk } from '@reduxjs/toolkit'
import axios from 'axios'
import { loadDashboardData, loadSuperAdminDashboard } from './dashboardSlice'

export const handleOpenScorecard = createAsyncThunk(
  'interview/openScorecard',
  async (candidate, { getState, rejectWithValue }) => {
    try {
      const { API_BASE_URL, token } = getState().auth
      const role = getState().auth.role
      const linkId = candidate.link_id || candidate.session_id || candidate.id
      
      // For superadmin/master use the superadmin endpoint which works across all admins
      // For regular admins use the standard admin endpoint
      const endpoint = (role === 'super_admin' || role === 'master')
        ? `${API_BASE_URL}/superadmin/interview/${linkId}`
        : `${API_BASE_URL}/admin/interview/${linkId}`

      let res
      try {
        res = await axios.get(endpoint, { headers: { Authorization: `Bearer ${token}` } })
      } catch (firstErr) {
        // Fallback: try the other endpoint
        const fallback = (role === 'super_admin' || role === 'master')
          ? `${API_BASE_URL}/admin/interview/${linkId}`
          : `${API_BASE_URL}/superadmin/interview/${linkId}`
        res = await axios.get(fallback, { headers: { Authorization: `Bearer ${token}` } })
      }
      return { candidate, detail: res.data }
    } catch (err) {
      const errorMsg = err.response?.data?.detail || err.response?.data?.message || err.message || 'Failed to open scorecard'
      return rejectWithValue(typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : errorMsg)
    }
  }
)

export const handleDeleteSession = createAsyncThunk(
  'interview/deleteSession',
  async (linkId, { getState, dispatch, rejectWithValue }) => {
    try {
      const { API_BASE_URL, token } = getState().auth
      await axios.delete(`${API_BASE_URL}/api/interview/session/${linkId}`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      alert("Session deleted successfully.")
      dispatch(loadDashboardData())
      return linkId
    } catch (err) {
      const errorMsg = err.response?.data?.detail || err.response?.data?.message || err.message || 'Failed to delete session'
      return rejectWithValue(typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : errorMsg)
    }
  }
)

export const handleUpdateDecision = createAsyncThunk(
  'interview/updateDecision',
  async ({ linkId, decision, talent_pool_status, rejection_reason }, { getState, dispatch, rejectWithValue }) => {
    try {
      const { API_BASE_URL, token, role, adminUser } = getState().auth
      const payload = { link_id: linkId, decision }
      if (talent_pool_status !== undefined && talent_pool_status !== null && talent_pool_status !== '') {
        payload.talent_pool_status = talent_pool_status
      }
      if (rejection_reason !== undefined && rejection_reason !== null) {
        payload.rejection_reason = rejection_reason
      }
      const res = await axios.post(`${API_BASE_URL}/admin/update-decision`, payload, {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = res?.data || {}
      const actorName = data.decision_by_name || adminUser?.name || adminUser?.username || 'Admin'
      const actorId = data.decision_by_id || adminUser?.id || adminUser?._id || null
      const decNorm = String(decision || '').trim().toLowerCase()
      const nowIso = data.decision_at || new Date().toISOString()

      const updatedFields = {
        linkId,
        decision,
        talent_pool_status,
        rejection_reason: data.rejection_reason ?? (decNorm === 'rejected' ? (rejection_reason || null) : null),
        decision_by_name: actorName,
        decision_by_id: actorId,
        decision_by_role: data.decision_by_role || role || 'admin',
        decision_at: nowIso,
        last_action_by_name: data.last_action_by_name || actorName,
        approved_by: data.approved_by ?? (['selected', 'hired', 'approved'].includes(decNorm) ? actorName : null),
        approved_by_id: data.approved_by_id ?? (['selected', 'hired', 'approved'].includes(decNorm) ? actorId : null),
        approved_at: data.approved_at ?? (['selected', 'hired', 'approved'].includes(decNorm) ? nowIso : null),
        rejected_by: data.rejected_by ?? (decNorm === 'rejected' ? actorName : null),
        rejected_by_id: data.rejected_by_id ?? (decNorm === 'rejected' ? actorId : null),
        rejected_at: data.rejected_at ?? (decNorm === 'rejected' ? nowIso : null),
        pending_by: data.pending_by ?? (['pending', 'reconsidered', ''].includes(decNorm) ? actorName : null),
        pending_by_id: data.pending_by_id ?? (['pending', 'reconsidered', ''].includes(decNorm) ? actorId : null),
        pending_at: data.pending_at ?? (['pending', 'reconsidered', ''].includes(decNorm) ? nowIso : null),
      }

      if (role === 'superadmin' || role === 'super_admin' || role === 'master') {
        const selectedAdminFilter = getState().dashboard?.selectedAdminFilter || null
        dispatch(loadSuperAdminDashboard({ adminFilter: selectedAdminFilter }))
      } else {
        dispatch(loadDashboardData())
      }
      return updatedFields
    } catch (err) {
      const errorMsg = err.response?.data?.detail || err.response?.data?.message || err.message || 'Failed to update decision'
      return rejectWithValue(typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : errorMsg)
    }
  }
)

// ─── SuperAdmin Thunks ─────────────────────────────────
export const createSuperAdminInterview = createAsyncThunk(
  'interview/createSuperAdminInterview',
  async (interviewData, { getState, rejectWithValue }) => {
    try {
      const { API_BASE_URL, token } = getState().auth
      const res = await axios.post(`${API_BASE_URL}/superadmin/interview/create`, interviewData, {
        headers: { Authorization: `Bearer ${token}` }
      })
      return res.data
    } catch (err) {
      const errorMsg = err.response?.data?.detail || err.response?.data?.message || err.message || 'Failed to create interview'
      return rejectWithValue(typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : errorMsg)
    }
  }
)

const interviewSlice = createSlice({
  name: 'interview',
  initialState: {
    liveResultsModalOpen: false,
    selectedCandidate: null,
    candidateDetail: null,
    loadingDetail: false,
    status: 'idle',
    error: null
  },
  reducers: {
    setLiveResultsModalOpen: (state, action) => {
      state.liveResultsModalOpen = action.payload
    },
    setSelectedCandidate: (state, action) => {
      state.selectedCandidate = action.payload
      if (!action.payload) {
        state.candidateDetail = null
      }
    }
  },
  extraReducers: (builder) => {
    builder
      .addCase(handleOpenScorecard.pending, (state, action) => {
        state.loadingDetail = true
        state.selectedCandidate = action.meta.arg
      })
      .addCase(handleOpenScorecard.fulfilled, (state, action) => {
        state.loadingDetail = false
        state.selectedCandidate = action.payload.candidate
        state.candidateDetail = action.payload.detail
      })
      .addCase(handleOpenScorecard.rejected, (state, action) => {
        state.loadingDetail = false
        state.error = action.payload
      })
      .addCase(handleDeleteSession.pending, (state) => {
        state.status = 'loading'
      })
      .addCase(handleDeleteSession.fulfilled, (state) => {
        state.status = 'succeeded'
      })
      .addCase(handleDeleteSession.rejected, (state, action) => {
        state.status = 'failed'
        state.error = action.payload
      })
      .addCase(handleUpdateDecision.fulfilled, (state, action) => {
        if (state.selectedCandidate && (state.selectedCandidate.link_id === action.payload.linkId || state.selectedCandidate.id === action.payload.linkId)) {
          state.selectedCandidate.decision = action.payload.decision
          if (action.payload.decision === 'rejected') {
            state.selectedCandidate.rejection_reason = action.payload.rejection_reason
          } else {
            state.selectedCandidate.rejection_reason = null
          }
        }
      })
      .addCase(createSuperAdminInterview.pending, (state) => {
        state.status = 'loading'
      })
      .addCase(createSuperAdminInterview.fulfilled, (state) => {
        state.status = 'succeeded'
      })
      .addCase(createSuperAdminInterview.rejected, (state, action) => {
        state.status = 'failed'
        state.error = action.payload
      })
  }
})

export const { setLiveResultsModalOpen, setSelectedCandidate } = interviewSlice.actions
export default interviewSlice.reducer
