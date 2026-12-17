/**
 * Login.jsx — Citizen authentication with Password Login + Optional OTP Login.
 *
 * Works for ANY registered mobile number:
 *   - Tab 1 (Password): Mobile + Password → POST /api/auth/login → JWT
 *   - Tab 2 (OTP):      Mobile → POST /api/auth/send-otp → OTP → POST /api/auth/verify-otp → JWT
 */

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  loginWithPassword, sendOTP, verifyOTP, resendOTP, getDevOTP, cleanMobileInput,
} from '../api/services';

export default function Login({ onNavigate }) {
  const { login } = useAuth();

  const [mode,     setMode]     = useState('password'); // 'password' | 'otp'
  const [step,     setStep]     = useState(1);          // OTP mode: 1 = mobile, 2 = otp
  const [mobile,   setMobile]   = useState('');
  const [password, setPassword] = useState('');
  const [showPwd,  setShowPwd]  = useState(false);
  const [otp,      setOtp]      = useState('');
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState('');
  const [info,     setInfo]     = useState('');
  const [timer,    setTimer]    = useState(0);
  const [devOtp,   setDevOtp]   = useState(null);
  const timerRef                = useRef(null);

  const startTimer = (s = 30) => {
    setTimer(s);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setTimer((t) => {
        if (t <= 1) { clearInterval(timerRef.current); return 0; }
        return t - 1;
      });
    }, 1000);
  };
  useEffect(() => () => clearInterval(timerRef.current), []);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setStep(1);
    setOtp('');
    setError('');
    setInfo('');
    setDevOtp(null);
  };

  const fetchDevOtpFallback = async (mob) => {
    await new Promise((r) => setTimeout(r, 400));
    const code = await getDevOTP(mob);
    if (code) setDevOtp(code);
  };

  // ── Password Login ────────────────────────────────────────
  const handlePasswordLogin = async (e) => {
    e.preventDefault();
    setError(''); setInfo('');
    if (!/^\d{10}$/.test(mobile)) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    setLoading(true);
    try {
      const data = await loginWithPassword(mobile, password);
      login(data);
      onNavigate('Dashboard');
    } catch (err) {
      const status = err.response?.status;
      const msg    = err.response?.data?.detail || 'Login failed. Please check your credentials.';
      if (!err.response) {
        setError('Cannot connect to server. Make sure the backend is running on port 8000.');
      } else if (status === 400 || status === 403) {
        setError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  // ── OTP Step 1: Send OTP ──────────────────────────────────
  const handleSendOTP = async (e) => {
    e.preventDefault();
    setError(''); setInfo(''); setDevOtp(null);
    if (!/^\d{10}$/.test(mobile)) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    setLoading(true);
    try {
      const res = await sendOTP(mobile);
      setStep(2);
      startTimer(30);
      setInfo(res.message || `OTP sent to +91 ${mobile}`);
      if (res.data?.dev_otp) {
        setDevOtp(res.data.dev_otp);
      } else {
        fetchDevOtpFallback(mobile);
      }
    } catch (err) {
      const status = err.response?.status;
      const msg    = err.response?.data?.detail || 'Failed to send OTP';
      if (!err.response)
        setError('Cannot connect to server. Make sure the backend is running on port 8000.');
      else if (status === 404)
        setError('Mobile number not registered. Please register first.');
      else
        setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // ── OTP Step 2: Verify OTP ────────────────────────────────
  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(otp)) {
      setError('Enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const data = await verifyOTP(mobile, otp);
      login(data);
      onNavigate('Dashboard');
    } catch (err) {
      const status = err.response?.status;
      const msg    = err.response?.data?.detail || 'Verification failed';
      setError(status === 429 ? 'Too many wrong attempts. Request a new OTP.' : msg);
    } finally {
      setLoading(false);
    }
  };

  // ── Resend OTP ────────────────────────────────────────────
  const handleResend = async () => {
    setError(''); setInfo(''); setDevOtp(null);
    setLoading(true);
    try {
      const res = await resendOTP(mobile);
      setOtp('');
      startTimer(30);
      setInfo(res.message || 'New OTP sent.');
      if (res.data?.dev_otp) {
        setDevOtp(res.data.dev_otp);
      } else {
        fetchDevOtpFallback(mobile);
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to resend OTP');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={S.page}>
      <div style={S.govBanner}>
        <span>🇮🇳</span>
        <span style={{ marginLeft: 8 }}>Government of India — Digital Vanshavali Platform</span>
      </div>

      <div style={S.card}>
        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 44 }}>🌳</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>
            <span style={{ color: '#0D2B55' }}>Vansha</span>
            <span style={{ color: '#1A7A4C' }}>vad</span>
          </div>
          <p style={S.tagline}>Digital Vanshavali Certificate System</p>
          <p style={{ fontSize: 11, color: '#6B7280', marginTop: 3 }}>
            Authenticated Family Lineage &amp; e-Governance Portal
          </p>
        </div>

        {/* Auth Mode Tabs */}
        <div style={S.tabs}>
          <button
            type="button"
            style={{ ...S.tab, ...(mode === 'password' ? S.tabActive : {}) }}
            onClick={() => switchMode('password')}
          >
            🔑 Password Login
          </button>
          <button
            type="button"
            style={{ ...S.tab, ...(mode === 'otp' ? S.tabActive : {}) }}
            onClick={() => switchMode('otp')}
          >
            📱 OTP Login
          </button>
        </div>

        {/* ══ MODE 1: PASSWORD LOGIN ══ */}
        {mode === 'password' && (
          <form onSubmit={handlePasswordLogin}>
            <h2 style={S.formTitle}>Citizen Sign In</h2>
            <p style={S.formSub}>
              Sign in with your registered 10-digit mobile number and password.
            </p>

            <label style={S.label}>Mobile number *</label>
            <div style={S.mobileRow}>
              <span style={S.countryCode}>+91</span>
              <input
                style={S.mobileInput}
                type="tel"
                placeholder="Enter 10-digit mobile"
                value={mobile}
                onChange={(e) => setMobile(cleanMobileInput(e.target.value))}
                autoFocus
              />
            </div>

            <label style={S.label}>Password *</label>
            <div style={S.pwdWrap}>
              <input
                style={S.pwdInput}
                type={showPwd ? 'text' : 'password'}
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                style={S.eyeBtn}
                onClick={() => setShowPwd((v) => !v)}
              >
                {showPwd ? 'Hide' : 'Show'}
              </button>
            </div>

            {error && <Callout type="error">{error}</Callout>}

            <button style={S.btnPrimary} type="submit" disabled={loading}>
              {loading ? '⏳ Signing in...' : 'Sign In →'}
            </button>

            <div style={{ textAlign: 'center', marginBottom: 10 }}>
              <button
                type="button"
                style={S.link}
                onClick={() => switchMode('otp')}
              >
                Login with OTP instead
              </button>
            </div>
          </form>
        )}

        {/* ══ MODE 2: OTP LOGIN — STEP 1 ══ */}
        {mode === 'otp' && step === 1 && (
          <form onSubmit={handleSendOTP}>
            <h2 style={S.formTitle}>OTP Sign In</h2>
            <p style={S.formSub}>
              Enter your registered mobile number to receive a 6-digit One-Time Password.
            </p>

            <label style={S.label}>Mobile number *</label>
            <div style={S.mobileRow}>
              <span style={S.countryCode}>+91</span>
              <input
                style={S.mobileInput}
                type="tel"
                placeholder="Enter 10-digit mobile"
                value={mobile}
                onChange={(e) => setMobile(cleanMobileInput(e.target.value))}
                autoFocus
              />
            </div>

            {error && <Callout type="error">{error}</Callout>}

            <button style={S.btnPrimary} type="submit" disabled={loading}>
              {loading ? '⏳ Sending OTP...' : 'Send OTP →'}
            </button>
          </form>
        )}

        {/* ══ MODE 2: OTP LOGIN — STEP 2 ══ */}
        {mode === 'otp' && step === 2 && (
          <form onSubmit={handleVerifyOTP}>
            <h2 style={S.formTitle}>Enter OTP</h2>
            {info && <Callout type="success">{info}</Callout>}

            <p style={S.formSub}>
              Enter the 6-digit OTP for <strong>+91 {mobile}</strong>{' — '}
              <button
                type="button"
                style={S.link}
                onClick={() => { setStep(1); setOtp(''); setError(''); setInfo(''); setDevOtp(null); }}
              >
                Change
              </button>
            </p>

            {devOtp && (
              <div style={S.devBox}>
                <div style={S.devBoxHeader}>🛠 Development Mode — Verification OTP</div>
                <div style={S.devBoxBody}>
                  <span style={S.devOtpCode}>{devOtp}</span>
                  <button
                    type="button"
                    style={S.devFillBtn}
                    onClick={() => setOtp(devOtp)}
                  >
                    Fill OTP ↓
                  </button>
                </div>
                <p style={S.devBoxNote}>
                  Generated for +91 {mobile}. Hidden automatically in production mode.
                </p>
              </div>
            )}

            <label style={S.label}>One-Time Password (OTP) *</label>
            <input
              style={{ ...S.input, letterSpacing: 10, fontSize: 22, textAlign: 'center' }}
              type="tel"
              placeholder="——————"
              value={otp}
              maxLength={6}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              autoFocus
            />

            {error && <Callout type="error">{error}</Callout>}

            <button
              style={S.btnPrimary}
              type="submit"
              disabled={loading || otp.length < 6}
            >
              {loading ? '⏳ Verifying...' : 'Verify & Login →'}
            </button>

            <div style={S.resendRow}>
              {timer > 0 ? (
                <span style={{ color: '#9CA3AF', fontSize: 13 }}>
                  Resend OTP in <strong>{timer}s</strong>
                </span>
              ) : (
                <button
                  type="button"
                  style={S.link}
                  onClick={handleResend}
                  disabled={loading}
                >
                  Resend OTP
                </button>
              )}
            </div>
          </form>
        )}

        <div style={S.divider} />

        <div style={S.switchRow}>
          New citizen / different number?{' '}
          <button
            type="button"
            style={S.link}
            onClick={() => onNavigate('Register')}
          >
            Register here
          </button>
        </div>

        <div style={S.footer}>
          © {new Date().getFullYear()} Vanshavad · Digital India Initiative ·
          Secured with JWT &amp; PBKDF2 Authentication.
        </div>
      </div>
    </div>
  );
}

function Callout({ type, children }) {
  const map = {
    error:   { background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#DC2626' },
    success: { background: '#EDF7F2', border: '1px solid #A7F3D0', color: '#065F46' },
    info:    { background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1D4ED8' },
  };
  return <div style={{ ...S.callout, ...map[type] }}>{children}</div>;
}

const S = {
  page:        { minHeight: '100vh', background: '#F0F4F8', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 20 },
  govBanner:   { width: '100%', maxWidth: 480, background: '#1a3a5c', color: '#fff', fontSize: 12, padding: '8px 16px', borderRadius: '8px 8px 0 0', display: 'flex', alignItems: 'center' },
  card:        { width: '100%', maxWidth: 480, background: '#fff', borderRadius: '0 0 12px 12px', border: '1px solid #D1D5DB', borderTop: 'none', padding: '28px 34px', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' },
  tagline:     { fontSize: 14, color: '#374151', textAlign: 'center', marginTop: 3 },
  tabs:        { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, background: '#F3F4F6', padding: 4, borderRadius: 10, marginBottom: 20 },
  tab:         { border: 'none', background: 'transparent', padding: '9px 10px', borderRadius: 7, fontSize: 13, fontWeight: 500, color: '#6B7280', cursor: 'pointer', fontFamily: 'inherit' },
  tabActive:   { background: '#fff', color: '#0D2B55', fontWeight: 600, boxShadow: '0 1px 3px rgba(0,0,0,0.08)' },
  divider:     { height: 1, background: 'linear-gradient(to right,#0D2B55,#1A7A4C)', margin: '18px 0' },
  formTitle:   { fontSize: 18, fontWeight: 600, color: '#0D2B55', marginBottom: 4 },
  formSub:     { fontSize: 13, color: '#6B7280', marginBottom: 16, lineHeight: 1.55 },
  label:       { display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 6 },
  mobileRow:   { display: 'flex', border: '1px solid #D1D5DB', borderRadius: 8, overflow: 'hidden', marginBottom: 14 },
  countryCode: { padding: '11px 12px', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, borderRight: '1px solid #D1D5DB', whiteSpace: 'nowrap' },
  mobileInput: { flex: 1, padding: '11px 13px', border: 'none', outline: 'none', fontSize: 15, color: '#111', fontFamily: 'inherit' },
  pwdWrap:     { display: 'flex', border: '1px solid #D1D5DB', borderRadius: 8, overflow: 'hidden', marginBottom: 14 },
  pwdInput:    { flex: 1, padding: '11px 13px', border: 'none', outline: 'none', fontSize: 14, color: '#111', fontFamily: 'inherit' },
  eyeBtn:      { border: 'none', background: '#F9FAFB', borderLeft: '1px solid #E5E7EB', padding: '0 12px', fontSize: 12, fontWeight: 600, color: '#0D2B55', cursor: 'pointer', fontFamily: 'inherit' },
  input:       { width: '100%', padding: '11px 13px', border: '1px solid #D1D5DB', borderRadius: 8, fontSize: 15, color: '#111', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', marginBottom: 14 },
  btnPrimary:  { width: '100%', background: '#0D2B55', color: '#fff', border: 'none', padding: 13, borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 12, letterSpacing: 0.3 },
  callout:     { borderRadius: 8, padding: '10px 13px', fontSize: 13, marginBottom: 12, lineHeight: 1.6 },
  devBox:      { background: '#FEFCE8', border: '2px solid #EAB308', borderRadius: 10, marginBottom: 14, overflow: 'hidden' },
  devBoxHeader:{ background: '#EAB308', color: '#1C1917', fontSize: 12, fontWeight: 700, padding: '6px 14px', letterSpacing: 0.3 },
  devBoxBody:  { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px' },
  devOtpCode:  { fontSize: 32, fontWeight: 700, fontFamily: 'monospace', color: '#1C1917', letterSpacing: 8 },
  devFillBtn:  { background: '#0D2B55', color: '#fff', border: 'none', borderRadius: 7, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
  devBoxNote:  { fontSize: 11, color: '#78716C', padding: '0 14px 10px', margin: 0, lineHeight: 1.5 },
  switchRow:   { textAlign: 'center', fontSize: 13, color: '#6B7280', marginBottom: 8 },
  resendRow:   { textAlign: 'center', marginBottom: 12, fontSize: 13 },
  link:        { background: 'none', border: 'none', color: '#1A7A4C', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, textDecoration: 'underline', padding: 0 },
  footer:      { fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 18, lineHeight: 1.6 },
};