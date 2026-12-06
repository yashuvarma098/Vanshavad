/**
 * services.js — All API call functions.
 * Added: registerUser, verifyAadhaar, resendOTP, getOTPStatus
 * Existing functions kept unchanged.
 */

import API from './axios';

// ══ AUTH ══════════════════════════════════════════════════════

/** Step 1 of registration — send profile + trigger OTP */
export const registerUser = async (data) => {
  const res = await API.post('/auth/register', data);
  return res.data;
};

/** Demo Aadhaar verification (synthetic data only) */
export const verifyAadhaar = async (data) => {
  const res = await API.post('/auth/verify-aadhaar', data);
  return res.data;
};

/** Send OTP for login (mobile must already be registered) */
export const sendOTP = async (mobile) => {
  const res = await API.post('/auth/send-otp', { mobile });
  return res.data;
};

/** Resend OTP — backend enforces 30s cooldown */
export const resendOTP = async (mobile) => {
  const res = await API.post('/auth/resend-otp', { mobile });
  return res.data;
};

/** Get OTP cooldown status for the resend timer */
export const getOTPStatus = async (mobile) => {
  const res = await API.get(`/auth/otp-status?mobile=${mobile}`);
  return res.data;
};

/** Verify OTP → returns JWT + user info */
export const verifyOTP = async (mobile, otp) => {
  const res = await API.post('/auth/verify-otp', { mobile, otp });
  localStorage.setItem('vanshavad_token', res.data.access_token);
  localStorage.setItem('vanshavad_user',  JSON.stringify(res.data));
  return res.data;
};

export const setupProfile = async (data) => {
  const res = await API.post('/auth/setup-profile', data);
  return res.data;
};

export const getCurrentUser = async () => {
  const res = await API.get('/auth/me');
  return res.data;
};

export const getStoredUser = () => {
  try {
    const u = localStorage.getItem('vanshavad_user');
    return u ? JSON.parse(u) : null;
  } catch { return null; }
};

export const logout = () => {
  localStorage.removeItem('vanshavad_token');
  localStorage.removeItem('vanshavad_user');
};

// ══ MEMBERS ═══════════════════════════════════════════════════

export const addMember = async (data) => {
  const res = await API.post('/members/add', data);
  return res.data;
};

export const getMembers = async (page = 1, limit = 20) => {
  const res = await API.get(`/members?page=${page}&limit=${limit}`);
  return res.data;
};

export const getMember = async (id) => {
  const res = await API.get(`/members/${id}`);
  return res.data;
};

export const updateMember = async (id, data) => {
  const res = await API.put(`/members/${id}`, data);
  return res.data;
};

export const deleteMember = async (id) => {
  const res = await API.delete(`/members/${id}`);
  return res.data;
};

export const linkRelationship = async (fromId, toId, relationType) => {
  const res = await API.post('/members/link', {
    from_member_id: fromId,
    to_member_id:   toId,
    relation_type:  relationType,
  });
  return res.data;
};

export const searchMembers = async (q) => {
  const res = await API.get(`/members/search/query?q=${encodeURIComponent(q)}`);
  return res.data;
};

export const getUpcomingBirthdays = async (days = 30) => {
  const res = await API.get(`/members/birthdays/upcoming?days=${days}`);
  return res.data;
};

// ══ TREE ══════════════════════════════════════════════════════

export const getFamilyTree = async () => {
  const res = await API.get('/tree');
  return res.data;
};

export const getTreeStats = async () => {
  const res = await API.get('/tree/stats');
  return res.data;
};

/**
 * The family tree of ONE member (read-only separate view).
 * GET /api/tree/member/{member_id}
 * Returns { root_id, main_root_id, nodes, edges, total_members, has_relations }
 */
export const getMemberFamilyTree = async (memberId) => {
  const res = await API.get(`/tree/member/${memberId}`);
  return res.data;
};

/**
 * A registered account's actual tree, fetched by its unique user id (users._id).
 * GET /api/tree/account/{user_id}  — only if that account has allowed you.
 */
export const getAccountTree = async (userId) => {
  const res = await API.get(`/tree/account/${userId}`);
  return res.data;
};

/** Ask the registered account behind one of YOUR members to share its tree. */
export const requestAccountLink = async (memberId, mobile) => {
  const res = await API.post('/tree/links/request', { member_id: memberId, mobile: mobile || null });
  return res.data;
};

/** Requests addressed to ME (and who I already share with). */
export const getIncomingLinks = async () => {
  const res = await API.get('/tree/links/incoming');
  return res.data;
};

/** action: 'allow' | 'decline' | 'revoke'.  memberId (optional): which of MY members is the requester. */
export const decideAccountLink = async (linkId, action, memberId) => {
  const res = await API.post(`/tree/links/${linkId}/decide`, { action, member_id: memberId || null });
  return res.data;
};

// ══ PHOTOS ════════════════════════════════════════════════════

export const uploadPhoto = async (memberId, file) => {
  const fd = new FormData();
  fd.append('file', file);
  const res = await API.post(`/photos/upload/${memberId}`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data;
};

export const deletePhoto = async (memberId) => {
  const res = await API.delete(`/photos/${memberId}`);
  return res.data;
};

export const getPhotoUrl = (memberId) => {
  const base = process.env.REACT_APP_API_URL || 'http://localhost:8000/api';
  return `${base}/photos/${memberId}`;
};

// ══ CERTIFICATE ════════════════════════════════════════════════

export const generateCertificate = async (data) => {
  const res = await API.post('/certificate/generate', data, { responseType: 'blob' });
  const blob = new Blob([res.data], { type: 'application/pdf' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `Vanshavali_${data.family_name}_${new Date().toLocaleDateString('en-IN').replace(/\//g,'-')}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { success: true };
};

// ── DEV ONLY ──────────────────────────────────────────────────
/**
 * Fetches the demo OTP from the backend.
 * Only works when backend APP_ENV=development.
 * Called by Register and Login pages after sending OTP.
 * Returns null silently in production (403 from backend).
 */
export const getDevOTP = async (mobile) => {
  try {
    const res = await API.get(`/auth/dev-otp?mobile=${mobile}`);
    return res.data?.otp || null;
  } catch {
    return null;   // 403 in production — silently ignored
  }
};