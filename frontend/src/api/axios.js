/**
 * axios.js
 * ────────
 * Central Axios instance used by ALL API calls.
 *
 * Why a central instance?
 * - Sets baseURL once — no need to repeat it everywhere
 * - Automatically attaches JWT token to every request
 * - Handles 401 (token expired) globally — redirects to login
 *
 * Usage in any component:
 *   import API from '../api/axios';
 *   const res = await API.get('/members');
 */

import axios from 'axios';

const API = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://localhost:8000/api',
  timeout: 15000,   // 15 second timeout
  headers: {
    'Content-Type': 'application/json',
  },
});

// ── Request interceptor ───────────────────────────────────────
// Runs BEFORE every request is sent
// Reads JWT from localStorage and adds it to Authorization header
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

// ── Response interceptor ──────────────────────────────────────
// Runs AFTER every response comes back
// If token expired (401) — clear storage and redirect to login
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('vanshavad_token');
      localStorage.removeItem('vanshavad_user');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default API;