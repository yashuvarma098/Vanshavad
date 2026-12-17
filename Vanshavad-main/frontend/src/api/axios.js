/**
 * axios.js
 * ────────
 * Central Axios instance used by ALL API calls.
 * - Attaches JWT token from localStorage to every request
 * - Emits 'vanshavad:auth-expired' when an authenticated request gets 401
 */

import axios from 'axios';

const API = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://localhost:8000/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

const PUBLIC_AUTH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/send-otp',
  '/auth/resend-otp',
  '/auth/verify-otp',
  '/auth/verify-aadhaar',
  '/auth/dev-otp',
];

// Attach JWT to every outgoing request
API.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('vanshavad_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Handle expired/invalid sessions cleanly without clobbering login errors
API.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || '';
    const isPublicAuth = PUBLIC_AUTH_PATHS.some((p) => url.includes(p));

    if (status === 401 && !isPublicAuth) {
      localStorage.removeItem('vanshavad_token');
      localStorage.removeItem('vanshavad_user');
      window.dispatchEvent(new CustomEvent('vanshavad:auth-expired'));
    }
    return Promise.reject(error);
  }
);

export default API;