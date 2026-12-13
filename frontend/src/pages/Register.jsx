/**
 * Register.jsx — Phase 3.
 *
 * CHANGES vs. the previous version (everything else is unchanged):
 *   1. Identity step has a "Skip for Now" button — Aadhaar demo verification is now OPTIONAL.
 *   2. Details step collects: full name, email, mobile, password (+ confirm), gender, date of birth.
 *      Family / surname is optional (taken from the name when empty). "Head of family" is no longer asked.
 *   3. registerUser() now also sends email + password, and aadhaar_ref = null when Aadhaar was skipped.
 *   4. OTP step, resend timer, dev-OTP box, exact backend error messages — unchanged.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  verifyAadhaar, registerUser, verifyOTP,
  resendOTP, getDevOTP,
} from '../api/services';

const DEMO_NUMBERS = [
  { number: '234567890123', name: 'Ramkumar Sharma', dob: '1945-01-05' },
  { number: '345678901234', name: 'Arvind Sharma',   dob: '1965-10-30' },
  { number: '456789012345', name: 'Sunil Sharma',    dob: '1968-06-14' },
  { number: '567890123456', name: 'Priya Sharma',    dob: '1972-10-18' },
  { number: '678901234567', name: 'Rohit Sharma',    dob: '1995-03-14' },
  { number: '452684588554', name: 'Meera Sharma',    dob: '1999-12-08' },
  { number: '789012345678', name: 'Ravindra Jogelar', dob: '1979-06-24' },
];

const STEPS = ['Identity check', 'Personal details', 'OTP verification'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function Register({ onNavigate }) {
  const { login } = useAuth();

  const [step,       setStep]    = useState(0);
  const [loading,    setLoading] = useState(false);
  const [error,      setError]   = useState('');
  const [info,       setInfo]    = useState('');
  const [aadhaarRef, setAadhaarRef] = useState('');
  const [timer,      setTimer]   = useState(0);
  const [devOtp,     setDevOtp]  = useState(null);
  const timerRef = useRef(null);

  // Aadhaar fields
  const [aadhaarNum,  setAadhaarNum]  = useState('');
  const [aadhaarName, setAadhaarName] = useState('');
  const [aadhaarDob,  setAadhaarDob]  = useState('');
  const [showDemo,    setShowDemo]    = useState(false);

  // Details fields
  const [fullName,   setFullName]   = useState('');
  const [email,      setEmail]      = useState('');
  const [mobile,     setMobile]     = useState('');
  const [password,   setPassword]   = useState('');
  const [password2,  setPassword2]  = useState('');
  const [showPw,     setShowPw]     = useState(false);
  const [gender,     setGender]     = useState('');   // used for the auto-created root member
  const [dob,        setDob]        = useState('');
  const [familyName, setFamilyName] = useState('');   // optional

  // OTP field
  const [otp, setOtp] = useState('');

  // Resend countdown
  const startTimer = (s = 30) => {
    setTimer(s);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setTimer(t => {
        if (t <= 1) { clearInterval(timerRef.current); return 0; }
        return t - 1;
      });
    }, 1000);
  };
  useEffect(() => () => clearInterval(timerRef.current), []);

  // ── Fetch dev OTP after registration ─────────────────────
  // Wait 800ms so backend has finished storing the OTP in MongoDB
  const fetchDevOtp = async (mob) => {
    await new Promise(r => setTimeout(r, 800));
    const code = await getDevOTP(mob);
    if (code) {
      setDevOtp(code);
    }
  };

  // ── Step 0: Aadhaar (optional) ────────────────────────────
  const handleAadhaar = async (e) => {
    e.preventDefault();
    setError(''); setInfo('');
    if (!/^\d{12}$/.test(aadhaarNum)) {
      setError('Aadhaar number must be exactly 12 digits'); return;
    }
    if (!aadhaarName.trim()) {
      setError('Enter full name as on Aadhaar'); return;
    }
    if (!aadhaarDob) {
      setError('Enter date of birth'); return;
    }
    setLoading(true);
    try {
      const res = await verifyAadhaar({
        aadhaar_number: aadhaarNum,
        full_name:      aadhaarName,
        dob:            aadhaarDob,
      });
      setAadhaarRef(res.data?.demo_ref || '');
      setFullName(aadhaarName);
      setDob(aadhaarDob);
      setStep(1);
      setInfo('[DEMO] Identity verified. Fill in your details below.');
    } catch (err) {
      // Show exact backend error
      const msg = !err.response
        ? 'Cannot connect to server. Make sure the backend is running on port 8000.'
        : (err.response.data?.detail || 'Aadhaar verification failed');
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // "Skip for Now" — go on without Aadhaar verification
  const handleSkip = () => {
    setError('');
    setAadhaarRef('');
    setAadhaarNum(''); setAadhaarName(''); setAadhaarDob('');
    setStep(1);
    setInfo('Identity verification skipped — you can register without it.');
  };

  const fillDemo = (entry) => {
    setAadhaarNum(entry.number);
    setAadhaarName(entry.name);
    setAadhaarDob(entry.dob);
    setShowDemo(false);
  };

  // ── Step 1: Register → send OTP ───────────────────────────
  const handleRegister = async (e) => {
    e.preventDefault();
    setError(''); setInfo('');

    // Client-side validation first
    if (fullName.trim().length < 2) { setError('Full name is required'); return; }
    if (!EMAIL_RE.test(email.trim())) { setError('Enter a valid email address'); return; }
    if (!/^\d{10}$/.test(mobile)) {
      setError('Enter a valid 10-digit mobile number (digits only, no spaces)'); return;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and contain a letter and a digit'); return;
    }
    if (password !== password2) { setError('The two passwords do not match'); return; }
    if (!gender) { setError('Please select your gender'); return; }

    setLoading(true);
    try {
      const payload = {
        mobile:      mobile,
        full_name:   fullName.trim(),
        email:       email.trim().toLowerCase(),
        password:    password,
        gender:      gender,
        dob:         dob || null,
        aadhaar_ref: aadhaarRef || null,      // null when "Skip for Now" was used
      };
      if (familyName.trim().length >= 2) payload.family_name = familyName.trim();

      const res = await registerUser(payload);

      // Success — move to OTP step
      setStep(2);
      startTimer(30);
      setDevOtp(null);
      setInfo(res.message || `OTP sent to +91${mobile}`);

      // Fetch dev OTP to display on screen (only works in dev mode)
      fetchDevOtp(mobile);

    } catch (err) {
      // ── show exact backend error, not generic message ──
      let msg = 'Registration failed';

      if (err.response?.data?.detail) {
        msg = err.response.data.detail;
      } else if (err.response?.data?.message) {
        msg = err.response.data.message;
      } else if (err.message) {
        msg = err.message;
      }

      // Add helpful hints based on status code
      if (err.response?.status === 409) {
        msg = err.response?.data?.detail || 'This mobile number is already registered. Please login instead.';
      } else if (err.response?.status === 503) {
        msg = `${msg} — Make sure APP_ENV=development is set in backend/.env`;
      } else if (err.response?.status === 422) {
        const d = err.response?.data?.detail;
        msg = 'Please check your details: ' + (Array.isArray(d) ? (d[0]?.msg || msg) : msg);
      } else if (!err.response) {
        msg = 'Cannot connect to server. Make sure the backend is running on port 8000.';
      }

      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // ── Step 2: Verify OTP ────────────────────────────────────
  const handleVerify = async (e) => {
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
      const msg    = err.response?.data?.detail || err.message || 'OTP verification failed';
      if (status === 429)
        setError('Too many wrong attempts. Click "Resend OTP" to get a new one.');
      else if (status === 400)
        setError('Invalid or expired OTP. Check the yellow box above for the correct OTP.');
      else
        setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // ── Resend OTP ────────────────────────────────────────────
  const handleResend = async () => {
    setError(''); setInfo('');
    setLoading(true);
    setDevOtp(null);
    try {
      await resendOTP(mobile);
      setOtp('');
      startTimer(30);
      setInfo('New OTP generated.');
      fetchDevOtp(mobile);
    } catch (err) {
      const msg = err.response?.data?.detail || err.message || 'Failed to resend OTP';
      setError(msg);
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
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 40 }}>🌳</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>
            <span style={{ color: '#0D2B55' }}>Vansha</span>
            <span style={{ color: '#1A7A4C' }}>vad</span>
          </div>
          <p style={S.tagline}>New Citizen Registration</p>
        </div>

        {/* Stepper */}
        <div style={S.stepper}>
          {STEPS.map((label, i) => (
            <React.Fragment key={label}>
              <div style={S.stepItem}>
                <div style={{
                  ...S.stepCircle,
                  background: i < step ? '#1A7A4C' : i === step ? '#0D2B55' : '#E5E7EB',
                  color: i <= step ? '#fff' : '#9CA3AF',
                }}>
                  {i < step ? '✓' : i + 1}
                </div>
                <span style={{
                  fontSize: 11,
                  color: i === step ? '#0D2B55' : '#9CA3AF',
                  fontWeight: i === step ? 600 : 400,
                }}>
                  {label}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div style={{
                  flex: 1, height: 1,
                  background: i < step ? '#1A7A4C' : '#E5E7EB',
                  margin: '0 6px 14px',
                }} />
              )}
            </React.Fragment>
          ))}
        </div>

        <div style={S.divider} />

        {/* ══ STEP 0 — Aadhaar (optional) ══ */}
        {step === 0 && (
          <form onSubmit={handleAadhaar}>
            <h2 style={S.formTitle}>Identity Verification <span style={S.optional}>(optional)</span></h2>

            <div style={S.demoNotice}>
              <strong>⚠ DEMO MODE:</strong> Synthetic verification only — not connected to UIDAI.
              <button type="button" style={S.demoToggle}
                onClick={() => setShowDemo(v => !v)}>
                {showDemo ? 'Hide demo numbers ▲' : 'Show demo Aadhaar numbers ▼'}
              </button>
            </div>

            {showDemo && (
              <div style={S.demoTable}>
                <p style={{ fontSize: 11, color: '#6B7280', marginBottom: 8 }}>
                  Click any row to auto-fill:
                </p>
                {DEMO_NUMBERS.map(d => (
                  <button type="button" key={d.number}
                    style={S.demoRow} onClick={() => fillDemo(d)}>
                    <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{d.number}</span>
                    <span style={{ fontSize: 12 }}>{d.name}</span>
                    <span style={{ fontSize: 11, color: '#9CA3AF' }}>{d.dob}</span>
                  </button>
                ))}
              </div>
            )}

            <label style={S.label}>Aadhaar number *</label>
            <input style={S.input} placeholder="12-digit Aadhaar number"
              value={aadhaarNum} maxLength={12}
              onChange={e => setAadhaarNum(e.target.value.replace(/\D/g, '').slice(0, 12))} />

            <label style={S.label}>Full name (as on Aadhaar) *</label>
            <input style={S.input} placeholder="e.g. Rohit Sharma"
              value={aadhaarName}
              onChange={e => setAadhaarName(e.target.value)} />

            <label style={S.label}>Date of birth *</label>
            <input type="date" style={S.input}
              value={aadhaarDob}
              onChange={e => setAadhaarDob(e.target.value)} />

            {error && <Callout type="error">{error}</Callout>}

            <button style={S.btnPrimary} type="submit" disabled={loading}>
              {loading ? '⏳ Verifying...' : 'Verify Identity →'}
            </button>

            <button type="button" style={S.btnSkip} onClick={handleSkip} disabled={loading}>
              Skip for Now
            </button>
            <p style={S.skipHint}>
              You can register without Aadhaar. Verification is optional.
            </p>
          </form>
        )}

        {/* ══ STEP 1 — Personal details ══ */}
        {step === 1 && (
          <form onSubmit={handleRegister}>
            <h2 style={S.formTitle}>Create Your Account</h2>
            {info && <Callout type="success">{info}</Callout>}

            <label style={S.label}>Full name *</label>
            <input style={S.input} placeholder="Your full name"
              value={fullName}
              onChange={e => setFullName(e.target.value)} />

            <label style={S.label}>Email *</label>
            <input style={S.input} type="email" placeholder="you@example.com"
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)} />

            <label style={S.label}>Mobile number * (OTP will be sent here)</label>
            <div style={{ ...S.mobileRow, marginBottom: 4 }}>
              <span style={S.countryCode}>+91</span>
              <input
                style={{ ...S.input, borderRadius: '0 8px 8px 0', borderLeft: 'none', marginBottom: 0 }}
                type="tel"
                placeholder="10-digit mobile (no spaces)"
                value={mobile}
                maxLength={10}
                onChange={e => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
              />
            </div>
            <p style={{ fontSize: 11, color: '#9CA3AF', margin: '0 0 14px' }}>
              In development mode, OTP appears on screen — no SMS needed.
            </p>

            <label style={S.label}>Password * (min 8 characters, with a letter and a digit)</label>
            <input style={S.input} type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Create a password"
              value={password}
              onChange={e => setPassword(e.target.value)} />

            <label style={S.label}>Confirm password *</label>
            <input style={{ ...S.input, marginBottom: 6 }} type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Re-enter the password"
              value={password2}
              onChange={e => setPassword2(e.target.value)} />
            <label style={S.showPw}>
              <input type="checkbox" checked={showPw} onChange={e => setShowPw(e.target.checked)} />
              {' '}Show password
            </label>

            <label style={S.label}>Your gender * (you become the root of your family tree)</label>
            <select style={S.input} value={gender} onChange={e => setGender(e.target.value)}>
              <option value="">Select gender</option>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </select>

            <label style={S.label}>Date of birth <span style={S.optional}>(optional)</span></label>
            <input type="date" style={S.input} value={dob}
              onChange={e => setDob(e.target.value)} />

            <label style={S.label}>Family / surname <span style={S.optional}>(optional — taken from your name if empty)</span></label>
            <input style={S.input} placeholder="e.g. Sharma"
              value={familyName}
              onChange={e => setFamilyName(e.target.value)} />

            {error && <Callout type="error">{error}</Callout>}

            <button style={S.btnPrimary} type="submit" disabled={loading}>
              {loading ? '⏳ Registering & generating OTP...' : 'Register & Send OTP →'}
            </button>
            <button type="button" style={S.btnBack}
              onClick={() => { setStep(0); setError(''); setInfo(''); }}>
              ← Back
            </button>
          </form>
        )}

        {/* ══ STEP 2 — OTP ══ */}
        {step === 2 && (
          <form onSubmit={handleVerify}>
            <h2 style={S.formTitle}>Verify Mobile Number</h2>
            {info && <Callout type="success">{info}</Callout>}

            <p style={S.formSub}>
              Enter the 6-digit OTP for <strong>+91 {mobile}</strong>
            </p>

            {/* Dev OTP display box — hidden in production */}
            {devOtp && (
              <div style={S.devBox}>
                <div style={S.devBoxHeader}>
                  🛠 Development Mode — Your OTP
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
                  Set FAST2SMS_API_KEY in backend/.env for real SMS.
                </p>
              </div>
            )}

            {/* Loading state while fetching dev OTP */}
            {!devOtp && (
              <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 8, padding: '10px 14px', marginBottom: 12, fontSize: 12, color: '#6B7280' }}>
                💡 In development mode, your OTP will appear above in a yellow box shortly.
                If it does not appear, check that <code>APP_ENV=development</code> is set in <code>backend/.env</code>.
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
              {loading ? '⏳ Verifying...' : 'Verify & Activate Account →'}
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
              OTP expires in <strong>5 minutes</strong>.
              Never share your OTP with anyone.
            </Callout>
          </form>
        )}

        <div style={S.divider} />
        <div style={S.switchRow}>
          Already registered?{' '}
          <button type="button" style={S.link} onClick={() => onNavigate('Login')}>
            Login here
          </button>
        </div>
        <div style={S.footer}>
          © {new Date().getFullYear()} Vanshavad · Digital India Initiative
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
  govBanner:   { width: '100%', maxWidth: 520, background: '#1a3a5c', color: '#fff', fontSize: 12, padding: '8px 16px', borderRadius: '8px 8px 0 0', display: 'flex', alignItems: 'center' },
  card:        { width: '100%', maxWidth: 520, background: '#fff', borderRadius: '0 0 12px 12px', border: '1px solid #D1D5DB', borderTop: 'none', padding: '28px 36px', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' },
  tagline:     { fontSize: 13, color: '#6B7280', textAlign: 'center', marginTop: 2 },
  stepper:     { display: 'flex', alignItems: 'center', marginBottom: 8 },
  stepItem:    { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0 },
  stepCircle:  { width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600 },
  divider:     { height: 1, background: 'linear-gradient(to right,#0D2B55,#1A7A4C)', margin: '16px 0' },
  formTitle:   { fontSize: 17, fontWeight: 600, color: '#0D2B55', marginBottom: 6 },
  formSub:     { fontSize: 13, color: '#6B7280', marginBottom: 14, lineHeight: 1.6 },
  label:       { display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5 },
  optional:    { fontWeight: 400, color: '#9CA3AF', fontSize: 11 },
  input:       { width: '100%', padding: '11px 13px', border: '1px solid #D1D5DB', borderRadius: 8, fontSize: 14, color: '#111', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', marginBottom: 13 },
  mobileRow:   { display: 'flex', border: '1px solid #D1D5DB', borderRadius: 8, overflow: 'hidden', marginBottom: 0 },
  countryCode: { padding: '11px 12px', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, borderRight: '1px solid #D1D5DB', whiteSpace: 'nowrap' },
  btnPrimary:  { width: '100%', background: '#0D2B55', color: '#fff', border: 'none', padding: 13, borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 10 },
  btnSkip:     { width: '100%', background: 'transparent', color: '#0D2B55', border: '1px solid #0D2B55', padding: 11, borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 6 },
  skipHint:    { fontSize: 11, color: '#9CA3AF', textAlign: 'center', margin: '0 0 6px' },
  showPw:      { display: 'block', fontSize: 12, color: '#6B7280', marginBottom: 14, cursor: 'pointer' },
  btnBack:     { width: '100%', background: 'transparent', color: '#6B7280', border: '1px solid #D1D5DB', padding: 10, borderRadius: 8, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 6 },
  callout:     { borderRadius: 8, padding: '10px 13px', fontSize: 13, marginBottom: 12, lineHeight: 1.6 },
  demoNotice:  { background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '10px 13px', fontSize: 12, color: '#92400E', marginBottom: 14, lineHeight: 1.6 },
  demoToggle:  { display: 'block', marginTop: 6, background: 'none', border: 'none', color: '#0D2B55', cursor: 'pointer', fontSize: 12, textDecoration: 'underline', padding: 0, fontFamily: 'inherit' },
  demoTable:   { background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 8, padding: 10, marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 4 },
  demoRow:     { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', background: '#fff', border: '1px solid #E5E7EB', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit', width: '100%', textAlign: 'left' },
  devBox:      { background: '#FEFCE8', border: '2px solid #EAB308', borderRadius: 10, marginBottom: 14, overflow: 'hidden' },
  devBoxHeader:{ background: '#EAB308', color: '#1C1917', fontSize: 12, fontWeight: 700, padding: '6px 14px', letterSpacing: 0.3 },
  devBoxBody:  { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px' },
  devOtpCode:  { fontSize: 34, fontWeight: 700, fontFamily: 'monospace', color: '#1C1917', letterSpacing: 8 },
  devFillBtn:  { background: '#0D2B55', color: '#fff', border: 'none', borderRadius: 7, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
  devBoxNote:  { fontSize: 11, color: '#78716C', padding: '0 14px 10px', margin: 0, lineHeight: 1.5 },
  switchRow:   { textAlign: 'center', fontSize: 13, color: '#6B7280', marginTop: 8, marginBottom: 8 },
  resendRow:   { textAlign: 'center', marginBottom: 12, fontSize: 13 },
  link:        { background: 'none', border: 'none', color: '#1A7A4C', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, textDecoration: 'underline', padding: 0 },
  footer:      { fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 12, lineHeight: 1.6 },
};