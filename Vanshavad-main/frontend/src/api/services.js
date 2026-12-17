/**
 * services.js — All API call functions.
 */

import API from './axios';

const notifyFamilyChanged = () => {
  window.dispatchEvent(new CustomEvent('vanshavad:family-changed'));
};

// ── Mobile normalization helper ───────────────────────────────
export const cleanMobileInput = (raw) => {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
};

// ══ AUTH ══════════════════════════════════════════════════════

/** Step 1 of registration — send profile + password + trigger OTP */
export const registerUser = async (data) => {
  const res = await API.post('/auth/register', data);
  return res.data;
};

/** Aadhaar verification (supports demo profiles + any valid 12-digit number) */
export const verifyAadhaar = async (data) => {
  const res = await API.post('/auth/verify-aadhaar', data);
  return res.data;
};

/** Password login — mobile + password → JWT + user info */
export const loginWithPassword = async (mobile, password) => {
  const res = await API.post('/auth/login', { mobile, password });
  localStorage.setItem('vanshavad_token', res.data.access_token);
  localStorage.setItem('vanshavad_user',  JSON.stringify(res.data));
  return res.data;
};

/** Send OTP for login (any registered mobile) */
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

/** Set or change password for authenticated user */
export const changePassword = async (currentPassword, newPassword) => {
  const res = await API.post('/auth/change-password', {
    current_password: currentPassword || null,
    new_password:     newPassword,
  });
  return res.data;
};

export const setupProfile = async (data) => {
  const res = await API.post('/auth/setup-profile', data);
  return res.data;
};

export const getCurrentUser = async () => {
  const res = await API.get('/auth/me');
  localStorage.setItem('vanshavad_user', JSON.stringify(res.data));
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
  notifyFamilyChanged();
  return res.data;
};

export const getMembers = async (page = 1, limit = 20) => {
  const res = await API.get('/members', { params: { page, limit } });
  return res.data;
};

export const getMember = async (id) => {
  const res = await API.get(`/members/${id}`);
  return res.data;
};

export const updateMember = async (id, data) => {
  const res = await API.put(`/members/${id}`, data);
  notifyFamilyChanged();
  return res.data;
};

export const deleteMember = async (id) => {
  const res = await API.delete(`/members/${id}`);
  notifyFamilyChanged();
  return res.data;
};

export const linkRelationship = async (fromId, toId, relationType) => {
  const res = await API.post('/members/link', {
    from_member_id: fromId,
    to_member_id:   toId,
    relation_type:  relationType,
  });
  notifyFamilyChanged();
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

export const getMemberFamilyTree = async (memberId) => {
  const res = await API.get(`/tree/member/${memberId}`);
  return res.data;
};

export const getAccountTree = async (userId) => {
  const res = await API.get(`/tree/account/${userId}`);
  return res.data;
};

export const requestAccountLink = async (memberId, mobile) => {
  const res = await API.post('/tree/links/request', { member_id: memberId, mobile: mobile || null });
  return res.data;
};

export const getIncomingLinks = async () => {
  const res = await API.get('/tree/links/incoming');
  return res.data;
};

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
  notifyFamilyChanged();
  return res.data;
};

export const deletePhoto = async (memberId) => {
  const res = await API.delete(`/photos/${memberId}`);
  notifyFamilyChanged();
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
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { success: true };
};

// ── DEV ONLY ──────────────────────────────────────────────────
export const getDevOTP = async (mobile) => {
  try {
    const res = await API.get(`/auth/dev-otp?mobile=${mobile}`);
    return res.data?.otp || null;
  } catch {
    return null;
  }
};