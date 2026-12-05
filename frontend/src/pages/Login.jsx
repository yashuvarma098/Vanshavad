/**
 * Login.jsx — OTP login with development OTP display.
 *
 * Step 1: Enter mobile → POST /api/auth/send-otp
 * Step 2: Enter OTP  → POST /api/auth/verify-otp → JWT → Dashboard
 *
 * DEV MODE (APP_ENV=development on backend):
 *   After OTP is sent, calls GET /api/auth/dev-otp → shows yellow box
 *   with the OTP and a "Fill OTP" button. No SMS needed.
 *
 * PRODUCTION (APP_ENV=production):
 *   /api/auth/dev-otp returns 403 → getDevOTP() returns null → box hidden.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { sendOTP, verifyOTP, resendOTP, getDevOTP } from '../api/services';

export default function Login({ onNavigate }) {
  const { login }             = useAuth();
  const [step,    setStep]    = useState(1);
  const [mobile,  setMobile]  = useState('');
  const [otp,     setOtp]     = useState('');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [info,    setInfo]    = useState('');
  const [timer,   setTimer]   = useState(0);
  const [devOtp,  setDevOtp]  = useState(null);
  const timerRef              = useRef(null);

  // Resend countdown
  const startTimer = (s = 30) => {
    setTimer(s);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setTimer(t => { if (t <= 1) { clearInterval(timerRef.current); return 0; } return t - 1; });
    }, 1000);
  };
  useEffect(() => () => clearInterval(timerRef.current), []);

  // Fetch dev OTP after sending
  const fetchDevOtp = async (mob) => {
    await new Promise(r => setTimeout(r, 600));
    const code = await getDevOTP(mob);
    if (code) setDevOtp(code);
  };

  // ── Step 1: Send OTP ──────────────────────────────────────
  const handleSendOTP = async (e) => {
    e.preventDefault();
    setError(''); setInfo(''); setDevOtp(null);
    if (!/^\d{10}$/.test(mobile)) {
      setError('Enter a valid 10-digit mobile number');
      return;
    }
    setLoading(true);
    try {
      await sendOTP(mobile);
      setStep(2);
      startTimer(30);
      setInfo(`OTP sent to +91 ${mobile}`);
      await fetchDevOtp(mobile);
    } catch (err) {
      const status = err.response?.status;
      const msg    = err.response?.data?.detail || 'Failed to send OTP';
      if (status === 404)
        setError('Mobile number not registered. Please register first.');
      else if (status === 429)
        setError(msg);
      else if (status === 503)
        setError('SMS delivery failed. Check FAST2SMS_API_KEY in backend/.env');
      else
        setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // ── Step 2: Verify OTP ────────────────────────────────────
  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(otp)) { setError('Enter the 6-digit OTP'); return; }
    setLoading(true);
    try {
      const data = await verifyOTP(mobile, otp);
      login(data);
      onNavigate('Dashboard');
    } catch (err) {
      const status = err.response?.status;
      const msg    = err.response?.data?.detail || 'Verification failed';
      if (status === 429)
        setError('Too many wrong attempts. Request a new OTP.');
      else
        setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // ── Resend OTP ────────────────────────────────────────────
  const handleResend = async () => {
    setError(''); setInfo(''); setDevOtp(null);
    setLoading(true);
    try {
      await resendOTP(mobile);
      setOtp('');
      startTimer(30);
      setInfo('New OTP sent.');
      await fetchDevOtp(mobile);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to resend OTP');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={S.page}>
      <div style={S.govBanner}>
        🇮🇳 <span style={{ marginLeft: 8 }}>Government of India — Digital Vanshavali Platform</span>
      </div>

      <div style={S.card}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{ fontSize: 48 }}>🌳</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>
            <span style={{ color: '#0D2B55' }}>Vansha</span>
            <span style={{ color: '#1A7A4C' }}>vad</span>
          </div>
          <p style={S.tagline}>Digital Vanshavali Certificate System</p>
          <p style={{ fontSize: 11, color: '#6B7280', marginTop: 3 }}>
            Department of Revenue — e-Governance Initiative
          </p>
        </div>

        <div style={S.divider} />

        {/* ══ Step 1 — Mobile ══ */}
        {step === 1 && (
          <form onSubmit={handleSendOTP}>
            <h2 style={S.formTitle}>Citizen Login</h2>
            <p style={S.formSub}>
              Enter your registered mobile number to receive a One-Time Password
            </p>

            <label style={S.label}>Mobile number *</label>
            <div style={S.mobileRow}>
              <span style={S.countryCode}>+91</span>
              <input
                style={S.mobileInput}
                type="tel"
                placeholder="Enter 10-digit mobile"
                value={mobile}
                maxLength={10}
                onChange={e => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                autoFocus
              />
            </div>

            {error && <Callout type="error">{error}</Callout>}

            <button style={S.btnPrimary} type="submit" disabled={loading}>
              {loading ? '⏳ Sending OTP...' : 'Send OTP →'}
            </button>

            <div style={S.switchRow}>
              Not registered?{' '}
              <button type="button" style={S.link}
                onClick={() => onNavigate('Register')}>
                Register here
              </button>
            </div>
          </form>
        )}

        {/* ══ Step 2 — OTP ══ */}
        {step === 2 && (
          <form onSubmit={handleVerifyOTP}>
            <h2 style={S.formTitle}>Enter OTP</h2>

            {info && <Callout type="success">{info}</Callout>}

            <p style={S.formSub}>
              A 6-digit OTP has been sent via SMS to{' '}
              <strong>+91 {mobile}</strong>{' — '}
              <button type="button" style={S.link}
                onClick={() => { setStep(1); setOtp(''); setError(''); setInfo(''); setDevOtp(null); }}>
                Change
              </button>
            </p>

            {/* ── DEV MODE OTP DISPLAY BOX ────────────────────
                Shown only when backend APP_ENV=development.
                getDevOTP() returns null in production → box stays hidden.
            ─────────────────────────────────────────────────── */}
            {devOtp && (
              <div style={S.devBox}>
                <div style={S.devBoxHeader}>
                  🛠 Development Mode — Demo OTP
                </div>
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
                  No SMS was sent. This box is hidden in production.
                  Set FAST2SMS_API_KEY in backend/.env for real SMS delivery.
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
              onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              autoFocus
            />

            {error && <Callout type="error">{error}</Callout>}

            <button style={S.btnPrimary} type="submit"
              disabled={loading || otp.length < 6}>
              {loading ? '⏳ Verifying...' : 'Verify & Login →'}
            </button>

            <div style={S.resendRow}>
              {timer > 0 ? (
                <span style={{ color: '#9CA3AF', fontSize: 13 }}>
                  Resend OTP in <strong>{timer}s</strong>
                </span>
              ) : (
                <button type="button" style={S.link}
                  onClick={handleResend} disabled={loading}>
                  Resend OTP
                </button>
              )}
            </div>

            <Callout type="info">
              OTP is valid for <strong>5 minutes</strong>.
              Vanshavad will never call you asking for your OTP.
            </Callout>
          </form>
        )}

        <div style={S.footer}>
          © {new Date().getFullYear()} Vanshavad · Digital India Initiative ·
          All data encrypted and stored securely.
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
  card:        { width: '100%', maxWidth: 480, background: '#fff', borderRadius: '0 0 12px 12px', border: '1px solid #D1D5DB', borderTop: 'none', padding: '32px 36px', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' },
  tagline:     { fontSize: 14, color: '#374151', textAlign: 'center', marginTop: 3 },
  divider:     { height: 1, background: 'linear-gradient(to right,#0D2B55,#1A7A4C)', margin: '20px 0' },
  formTitle:   { fontSize: 18, fontWeight: 600, color: '#0D2B55', marginBottom: 6 },
  formSub:     { fontSize: 13, color: '#6B7280', marginBottom: 16, lineHeight: 1.6 },
  label:       { display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 6 },
  mobileRow:   { display: 'flex', border: '1px solid #D1D5DB', borderRadius: 8, overflow: 'hidden', marginBottom: 14 },
  countryCode: { padding: '11px 12px', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, borderRight: '1px solid #D1D5DB', whiteSpace: 'nowrap' },
  mobileInput: { flex: 1, padding: '11px 13px', border: 'none', outline: 'none', fontSize: 15, color: '#111', fontFamily: 'inherit' },
  input:       { width: '100%', padding: '11px 13px', border: '1px solid #D1D5DB', borderRadius: 8, fontSize: 15, color: '#111', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', marginBottom: 14 },
  btnPrimary:  { width: '100%', background: '#0D2B55', color: '#fff', border: 'none', padding: 13, borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 14, letterSpacing: 0.3 },
  callout:     { borderRadius: 8, padding: '10px 13px', fontSize: 13, marginBottom: 12, lineHeight: 1.6 },
  // ── Dev OTP box ─────────────────────────────────────────────
  devBox:      { background: '#FEFCE8', border: '2px solid #EAB308', borderRadius: 10, marginBottom: 14, overflow: 'hidden' },
  devBoxHeader:{ background: '#EAB308', color: '#1C1917', fontSize: 12, fontWeight: 700, padding: '6px 14px', letterSpacing: 0.3 },
  devBoxBody:  { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px' },
  devOtpCode:  { fontSize: 34, fontWeight: 700, fontFamily: 'monospace', color: '#1C1917', letterSpacing: 8 },
  devFillBtn:  { background: '#0D2B55', color: '#fff', border: 'none', borderRadius: 7, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
  devBoxNote:  { fontSize: 11, color: '#78716C', padding: '0 14px 10px', margin: 0, lineHeight: 1.5 },
  // ────────────────────────────────────────────────────────────
  switchRow:   { textAlign: 'center', fontSize: 13, color: '#6B7280', marginBottom: 8 },
  resendRow:   { textAlign: 'center', marginBottom: 12, fontSize: 13 },
  link:        { background: 'none', border: 'none', color: '#1A7A4C', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, textDecoration: 'underline', padding: 0 },
  footer:      { fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 24, lineHeight: 1.6 },
};