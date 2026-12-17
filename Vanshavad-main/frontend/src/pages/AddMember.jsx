/**
 * AddMember.jsx
 * ─────────────
 * 4-step form to add a new family member.
 * Step 1 — Personal info
 * Step 2 — Family links (fetches real members from API)
 * Step 3 — Photo & notes
 * Step 4 — Review & confirm
 *
 * API calls:
 *   GET  /api/members       — loads existing members for "Related to" dropdown
 *   POST /api/members/add   — submits the new member
 *   POST /api/photos/upload/{id} — uploads photo after member is created
 */

import React, { useState, useEffect } from 'react';
import { addMember, getMembers, uploadPhoto } from '../api/services';

// ── Small SVG icon helper ─────────────────────────────────────
function Icon({ d, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {d}
    </svg>
  );
}

const ICONS = {
  user:     <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></>,
  calendar: <><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></>,
  map:      <><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></>,
  link:     <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></>,
  photo:    <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></>,
  check:    <><polyline points="20 6 9 17 4 12"/></>,
  arrow:    <><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></>,
  next:     <><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></>,
};

// ── Constants ─────────────────────────────────────────────────
const STEPS     = ['Personal info', 'Family links', 'Photo & extras', 'Review'];
const MALE_RELATIONS   = ['Father','Son','Brother','Grandfather','Grandson','Uncle','Nephew','Spouse'];
const FEMALE_RELATIONS = ['Mother','Daughter','Sister','Grandmother','Granddaughter','Aunt','Niece','Spouse'];
// Only relations that match the person's gender are offered (a Father must be Male, a Mother Female ...)
const relationsFor = (gender) =>
  gender === 'Male' ? MALE_RELATIONS : gender === 'Female' ? FEMALE_RELATIONS
  : Array.from(new Set([...MALE_RELATIONS, ...FEMALE_RELATIONS]));

// Where the person will appear in the tree
const PLACEMENT = {
  Father: "on the LEFT side of the tree (father's side)",
  Mother: "on the RIGHT side of the tree (mother's side)",
  Spouse: 'right next to them',
  Son: 'below them', Daughter: 'below them',
  Brother: 'beside you', Sister: 'beside you',
};
const GENDERS   = ['Male','Female','Other'];
const STATUSES  = ['Unmarried','Married','Widowed','Divorced'];
const STATES    = ['Maharashtra','Delhi','Gujarat','Rajasthan','Uttar Pradesh',
                   'Karnataka','Tamil Nadu','West Bengal','Madhya Pradesh','Bihar',
                   'Telangana','Andhra Pradesh','Kerala','Punjab','Haryana'];

const EMPTY_FORM = {
  firstName:'', lastName:'', gender:'', dob:'', mobile:'',
  email:'', occupation:'', status:'', city:'', state:'', notes:'',
  relation:'', relatedTo:'', viaParent:'',
  photo: null, photoPreview: null,
};

function apiErrorMessage(err, fallback) {
  const detail = err.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => item.msg).filter(Boolean);
    if (messages.length) return messages.join(', ');
  }
  return err.response ? fallback : 'Cannot connect to the server. Check that the backend is running.';
}

export default function AddMember({ onNavigate }) {
  const [step,        setStep]        = useState(0);
  const [form,        setForm]        = useState(EMPTY_FORM);
  const [errors,      setErrors]      = useState({});
  const [submitted,   setSubmitted]   = useState(false);
  const [submitting,  setSubmitting]  = useState(false);
  const [apiError,    setApiError]    = useState('');
  const [photoError,  setPhotoError]  = useState('');
  const [existingMembers, setExistingMembers] = useState([]);
  const [membersLoading,  setMembersLoading]  = useState(false);
  const [membersError,    setMembersError]    = useState('');
  const [membersReload,   setMembersReload]   = useState(0);

  // ── Fetch existing members for "Related to" dropdown ──────
  useEffect(() => {
    const loadMembers = async () => {
      setMembersLoading(true);
      try {
        const data = await getMembers(1, 100);
        const list = data.members || [];
        setExistingMembers(list);
        // you (the root) are selected automatically
        const me = list.find(m => m.is_self);
        if (me) setForm(f => (f.relatedTo ? f : { ...f, relatedTo: me.id }));
      } catch (err) {
        setMembersError(apiErrorMessage(err, 'Could not load family members. Please try again.'));
      } finally {
        setMembersLoading(false);
      }
    };
    loadMembers();
  }, [membersReload]);

  // ── Field updater ─────────────────────────────────────────
  const set = (key, val) => {
    setForm(f => ({ ...f, [key]: val, ...(key === 'relation' || key === 'relatedTo' ? { viaParent: '' } : {}) }));
    setErrors(e => ({ ...e, [key]: '' }));
  };

  // ── Photo preview ─────────────────────────────────────────
  const handlePhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Choose a JPG, PNG, or WEBP image.');
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('The selected photo is larger than 5 MB. Choose a smaller image.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') set('photoPreview', ev.target.result);
    };
    reader.onerror = () => {
      set('photo', null);
      set('photoPreview', null);
      setPhotoError('Could not preview this photo. Please choose another file.');
    };
    reader.readAsDataURL(file);
    set('photo', file);
  };

  // ── Validation per step ───────────────────────────────────
  const validate = () => {
    const e = {};
    if (step === 0) {
      if (!form.firstName.trim()) e.firstName = 'First name is required';
      if (!form.lastName.trim())  e.lastName  = 'Last name is required';
      if (!form.gender)           e.gender    = 'Select a gender';
      if (!form.dob)              e.dob       = 'Date of birth is required';
      if (!form.status)           e.status    = 'Select marital status';
    }
    if (step === 1) {
      if (membersLoading) e.relatedTo = 'Wait for your family members to finish loading.';
      else if (membersError) e.relatedTo = 'Family members could not be loaded. Please try again before continuing.';
      if (!form.relation) e.relation = 'Choose how this person is related';
      if (!form.relatedTo) e.relatedTo = 'Select who this member is related to';
      if (isGrandRelation) {
        if (parentChoices.length === 0) {
          e.viaParent = "Add this family member's father or mother first, then select them here.";
        } else if (!form.viaParent) {
          e.viaParent = 'Choose which parent this grandparent belongs to';
        }
      }
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = () => { if (validate()) setStep(s => s + 1); };
  const back = () => { setStep(s => s - 1); setApiError(''); };

  // ── Final submit ──────────────────────────────────────────
  const handleSubmit = async () => {
    setSubmitting(true);
    setApiError('');
    try {
      // Build payload matching MemberCreate schema
      const payload = {
        first_name:  form.firstName,
        last_name:   form.lastName,
        gender:      form.gender,
        dob:         form.dob,
        mobile:      form.mobile   || null,
        email:       form.email    || null,
        occupation:  form.occupation || null,
        status:      form.status,
        city:        form.city     || null,
        state:       form.state    || null,
        notes:       form.notes    || null,
        // a grandparent is saved as the Father / Mother of the chosen PARENT, so the tree knows
        // exactly whose parent they are (father's side → left, mother's side → right)
        relation:    isGrandRelation ? (form.relation === 'Grandfather' ? 'Father' : 'Mother') : (form.relation || null),
        related_to:  isGrandRelation ? form.viaParent : (form.relatedTo || null),
      };

      // POST to /api/members/add
      const newMember = await addMember(payload);
      setExistingMembers((members) => [
        ...members.filter((member) => member.id !== newMember.id),
        newMember,
      ]);

      // If photo was selected, upload it separately
      if (form.photo && newMember.id) {
        try {
          await uploadPhoto(newMember.id, form.photo);
        } catch (err) {
          setPhotoError(`The member was added, but the photo could not be uploaded. ${apiErrorMessage(err, 'Please try another JPG, PNG, or WEBP image.')}`);
        }
      }

      setSubmitted(true);
    } catch (err) {
      setApiError(apiErrorMessage(err, 'Failed to add member. Please check your inputs and try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    const me = existingMembers.find(m => m.is_self);
    setForm({ ...EMPTY_FORM, relatedTo: me ? me.id : '' });
    setStep(0);
    setSubmitted(false);
    setApiError('');
    setPhotoError('');
    setErrors({});
  };

  // ── Helper: find related member name for preview ──────────
  const relatedMemberName = existingMembers.find(
    m => m.id === form.relatedTo
  );
  const relatedName = relatedMemberName
    ? `${relatedMemberName.first_name} ${relatedMemberName.last_name}`
    : null;
  const relatedIsMe = !!relatedMemberName?.is_self;
  const isGrandRelation = form.relation === 'Grandfather' || form.relation === 'Grandmother';
  // the parents of the person we are adding a grandparent for
  const parentChoices = isGrandRelation && relatedMemberName
    ? (relatedMemberName.relations || [])
        .filter(r => r.relation_type === 'Son' || r.relation_type === 'Daughter')
        .map(r => existingMembers.find(m => m.id === String(r.member_id)))
        .filter(Boolean)
    : [];
  const viaParentMember = existingMembers.find(m => m.id === form.viaParent);

  // ── Success screen ────────────────────────────────────────
  if (submitted) {
    return (
      <main style={S.main}>
        <div style={S.successWrap}>
          <div style={S.successCircle}>
            <Icon d={ICONS.check} size={32} />
          </div>
          <h2 style={S.successTitle}>
            {photoError ? 'Member added, but photo upload failed' : 'Member added successfully!'}
          </h2>
          <p style={S.successSub}>
            <strong>{form.firstName} {form.lastName}</strong> has been added
            to the family tree. Relationships have been linked automatically.
          </p>
          {photoError && (
            <div style={S.errorBox} role="alert">⚠️ {photoError}</div>
          )}
          <div style={{ display:'flex', gap:'10px', justifyContent:'center' }}>
            <button style={S.btnPrimary} onClick={() => onNavigate('Family tree')}>
              View family tree
            </button>
            <button style={S.btnSecondary} onClick={reset}>
              Add another member
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main style={S.main}>

      {/* ── Page header ─────────────────────────────────── */}
      <div style={S.pageHeader}>
        <div>
          <h1 style={S.pageTitle}>Add family member</h1>
          <p style={S.pageSub}>Fill in the details to add a new member to the family tree</p>
        </div>
        <button style={S.btnSecondary} onClick={() => onNavigate('Dashboard')}>
          <Icon d={ICONS.arrow} size={14} /> Back
        </button>
      </div>

      {/* ── Stepper ─────────────────────────────────────── */}
      <div style={S.stepper}>
        {STEPS.map((label, i) => (
          <React.Fragment key={label}>
            <div style={S.stepItem}>
              <div style={{
                ...S.stepCircle,
                background: i < step ? '#1A7A4C' : i === step ? '#0D2B55' : '#E8E9EC',
                color:      i <= step ? '#fff' : '#9CA3AF',
              }}>
                {i < step ? <Icon d={ICONS.check} size={14} /> : i + 1}
              </div>
              <span style={{
                fontSize: '13px',
                fontWeight: i === step ? 600 : 400,
                color: i === step ? '#0D2B55' : i < step ? '#1A7A4C' : '#9CA3AF',
              }}>
                {label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div style={{ ...S.stepLine, background: i < step ? '#1A7A4C' : '#E8E9EC' }} />
            )}
          </React.Fragment>
        ))}
      </div>

      {/* ── Form card ───────────────────────────────────── */}
      <div style={S.card}>

        {/* ═══ STEP 0 — Personal info ════════════════════ */}
        {step === 0 && (
          <>
            <SectionHead icon={ICONS.user} title="Personal information" />
            <div style={S.grid2}>

              <Field label="First name *" error={errors.firstName}>
                <input style={S.input}
                  placeholder="e.g. Rohit"
                  value={form.firstName}
                  onChange={e => set('firstName', e.target.value)} />
              </Field>

              <Field label="Last name *" error={errors.lastName}>
                <input style={S.input}
                  placeholder="e.g. Sharma"
                  value={form.lastName}
                  onChange={e => set('lastName', e.target.value)} />
              </Field>

              <Field label="Gender *" error={errors.gender}>
                <select style={S.input} value={form.gender}
                  onChange={e => set('gender', e.target.value)}>
                  <option value="">Select gender</option>
                  {GENDERS.map(g => <option key={g}>{g}</option>)}
                </select>
              </Field>

              <Field label="Date of birth *" error={errors.dob}>
                <input type="date" style={S.input}
                  value={form.dob}
                  onChange={e => set('dob', e.target.value)} />
              </Field>

              <Field label="Mobile number" error={errors.mobile}>
                <input style={S.input} placeholder="10-digit number"
                  value={form.mobile}
                  onChange={e => set('mobile', e.target.value.replace(/\D/g,'').slice(0,10))} />
              </Field>

              <Field label="Email address" error={errors.email}>
                <input type="email" style={S.input} placeholder="name@email.com"
                  value={form.email}
                  onChange={e => set('email', e.target.value)} />
              </Field>

              <Field label="Occupation" error={errors.occupation}>
                <input style={S.input} placeholder="e.g. Software Engineer"
                  value={form.occupation}
                  onChange={e => set('occupation', e.target.value)} />
              </Field>

              <Field label="Marital status *" error={errors.status}>
                <select style={S.input} value={form.status}
                  onChange={e => set('status', e.target.value)}>
                  <option value="">Select status</option>
                  {STATUSES.map(s => <option key={s}>{s}</option>)}
                </select>
              </Field>

              <Field label="City" error={errors.city}>
                <input style={S.input} placeholder="e.g. Nagpur"
                  value={form.city}
                  onChange={e => set('city', e.target.value)} />
              </Field>

              <Field label="State" error={errors.state}>
                <select style={S.input} value={form.state}
                  onChange={e => set('state', e.target.value)}>
                  <option value="">Select state</option>
                  {STATES.map(s => <option key={s}>{s}</option>)}
                </select>
              </Field>
            </div>
          </>
        )}

        {/* ═══ STEP 1 — Family links ═════════════════════ */}
        {step === 1 && (
          <>
            <SectionHead icon={ICONS.link} title="Link to family tree" />

            {membersLoading ? (
              <p style={{ color:'#9CA3AF', fontSize:'13px', marginBottom:'16px' }}>
                Loading family members...
              </p>
            ) : (
              <>
              {membersError && (
                <div style={S.errorBox} role="alert">
                  {membersError}{' '}
                  <button
                    type="button"
                    style={S.retryButton}
                    onClick={() => {
                      setMembersError('');
                      setMembersReload((value) => value + 1);
                    }}
                  >
                    Retry
                  </button>
                </div>
              )}
              <div style={S.grid2}>
                <Field label="Relation type *" error={errors.relation}>
                  <select style={S.input} value={form.relation}
                    onChange={e => set('relation', e.target.value)}>
                    <option value="">Select relation</option>
                    {relationsFor(form.gender).map(r => <option key={r}>{r}</option>)}
                  </select>
                </Field>

                <Field label="Related to *" error={errors.relatedTo}>
                  <select style={S.input} value={form.relatedTo}
                    onChange={e => set('relatedTo', e.target.value)}>
                    <option value="">Select family member</option>
                    {existingMembers.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.is_self ? `You (${m.first_name} ${m.last_name})` : `${m.first_name} ${m.last_name}`}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              </>
            )}

            {/* Grandparents must be attached to ONE parent — otherwise the tree cannot place them */}
            {isGrandRelation && form.relatedTo && relatedName && (
              parentChoices.length > 0 ? (
                <div style={{ marginTop: '16px' }}>
                  <Field label={`Which parent of ${relatedIsMe ? 'yours' : relatedName} is ${form.firstName || 'this person'}'s child? *`} error={errors.viaParent}>
                    <select style={S.input} value={form.viaParent}
                      onChange={e => set('viaParent', e.target.value)}>
                      <option value="">Select parent</option>
                      {parentChoices.map(p => (
                        <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>
                      ))}
                    </select>
                  </Field>
                  <p style={{ fontSize: '11px', color: '#9CA3AF', margin: '4px 0 0' }}>
                    This places the {form.relation.toLowerCase()} on the father's side (left) or the mother's side (right).
                  </p>
                </div>
              ) : (
                <div style={S.infoBox}>
                  <strong>Add {relatedIsMe ? 'your' : `${relatedName}'s`} father or mother first.</strong>{' '}
                  A {form.relation.toLowerCase()} is the parent of one of them, so choose Father or Mother
                  here, add that parent, and then come back to add the {form.relation.toLowerCase()}.
                </div>
              )
            )}
            {isGrandRelation && errors.viaParent && parentChoices.length === 0 && (
              <p style={S.errorText} role="alert">{errors.viaParent}</p>
            )}

            {/* Relation preview */}
            {isGrandRelation && form.viaParent && viaParentMember && (
              <div style={S.successPreview}>
                <Icon d={ICONS.check} size={16} />
                <span>
                  <strong>{form.firstName || 'This member'} {form.lastName}</strong> will be added as the{' '}
                  <strong>{form.relation === 'Grandfather' ? 'father' : 'mother'}</strong> of{' '}
                  <strong>{viaParentMember.first_name} {viaParentMember.last_name}</strong>
                  {' '}(your {form.relation.toLowerCase()}) and shown above them, on the{' '}
                  <strong>{viaParentMember.gender === 'Female' ? 'right' : 'left'}</strong>.
                </span>
              </div>
            )}
            {!isGrandRelation && form.relation && form.relatedTo && relatedName && (
              <div style={S.successPreview}>
                <Icon d={ICONS.check} size={16} />
                <span>
                  <strong>{form.firstName || 'This member'} {form.lastName}</strong>
                  {' '}will be added as{' '}
                  {relatedIsMe ? 'your' : <>the</>}{' '}
                  <strong>{form.relation.toLowerCase()}</strong>
                  {relatedIsMe ? '' : <>{' '}of <strong>{relatedName}</strong></>}
                  {PLACEMENT[form.relation] && <> and shown <strong>{PLACEMENT[form.relation]}</strong></>}.
                </span>
              </div>
            )}

            <div style={S.infoBox}>
              <strong>How the tree is drawn:</strong> you are the root in the centre.
              Your <strong>father</strong> and his family go on the <strong>left</strong>,
              your <strong>mother</strong> and her family go on the <strong>right</strong>,
              your spouse beside you and your children below you.
              For a <em>Grandfather</em> or <em>Grandmother</em> you will be asked which parent
              they belong to, so they appear above that parent on the correct side.
            </div>
          </>
        )}

        {/* ═══ STEP 2 — Photo & notes ════════════════════ */}
        {step === 2 && (
          <>
            <SectionHead icon={ICONS.photo} title="Profile photo & notes" />

            {/* Photo upload */}
            <div style={{ marginBottom:'20px' }}>
              <label style={S.label}>Profile photo</label>
              <div style={{ display:'flex', alignItems:'center', gap:'16px', marginTop:'6px' }}>
                <div style={S.photoCircle}>
                  {form.photoPreview
                    ? <img src={form.photoPreview} alt="preview" style={S.photoImg} />
                    : <span style={{ fontSize:'28px' }}>👤</span>
                  }
                </div>
                <div>
                  <label style={S.uploadBtn}>
                    {form.photo ? '📷 Change photo' : '📷 Upload photo'}
                    <input type="file" accept="image/jpeg,image/png,image/webp"
                      style={{ display:'none' }}
                      onChange={handlePhoto} />
                  </label>
                  <p style={{ fontSize:'12px', color:'#9CA3AF', marginTop:'6px' }}>
                    JPG, PNG or WEBP · Max 5 MB
                  </p>
                </div>
                {photoError && !submitted && (
                  <p style={S.errorText} role="alert">{photoError}</p>
                )}
              </div>
            </div>

            <Field label="Additional notes" error="">
              <textarea
                style={{ ...S.input, resize:'vertical', minHeight:'100px' }}
                rows={4}
                placeholder="Any extra information about this member — awards, history, notes..."
                value={form.notes}
                onChange={e => set('notes', e.target.value)}
              />
            </Field>
          </>
        )}

        {/* ═══ STEP 3 — Review ═══════════════════════════ */}
        {step === 3 && (
          <>
            <SectionHead icon={ICONS.check} title="Review & confirm" />

            <div style={S.reviewGrid}>
              <ReviewSection title="Personal info">
                {[
                  { l:'Full name',    v:`${form.firstName} ${form.lastName}`.trim() || '—' },
                  { l:'Gender',       v: form.gender    || '—' },
                  { l:'Date of birth',v: form.dob       || '—' },
                  { l:'Occupation',   v: form.occupation || '—' },
                  { l:'Status',       v: form.status    || '—' },
                ]}
              </ReviewSection>

              <ReviewSection title="Contact & location">
                {[
                  { l:'Mobile',  v: form.mobile || '—' },
                  { l:'Email',   v: form.email  || '—' },
                  { l:'City',    v: form.city   || '—' },
                  { l:'State',   v: form.state  || '—' },
                ]}
              </ReviewSection>

              <ReviewSection title="Family link">
                {[
                  { l:'Relation',    v: form.relation  || 'None (root member)' },
                  { l:'Related to',  v: isGrandRelation && viaParentMember
                      ? `${relatedName} — through ${viaParentMember.first_name} ${viaParentMember.last_name}`
                      : (relatedName || '—') },
                ]}
              </ReviewSection>

              <ReviewSection title="Photo">
                {[
                  { l:'Profile photo', v: form.photo ? '✓ Ready to upload' : 'No photo' },
                ]}
              </ReviewSection>
            </div>

            {apiError && (
              <div style={S.errorBox}>⚠️ {apiError}</div>
            )}

            <div style={S.warningBox}>
              Please review the details above before submitting.
              Once added, the member will appear in the family tree immediately.
            </div>
          </>
        )}

        {/* ── Navigation buttons ───────────────────────── */}
        <div style={S.navRow}>
          <button
            style={{ ...S.btnSecondary, visibility: step === 0 ? 'hidden' : 'visible' }}
            onClick={back}
          >
            <Icon d={ICONS.arrow} size={14} /> Previous
          </button>

          {step < STEPS.length - 1 ? (
            <button style={S.btnPrimary} onClick={next}>
              Next step <Icon d={ICONS.next} size={14} />
            </button>
          ) : (
            <button
              style={{ ...S.btnPrimary, background:'#1A7A4C', opacity: submitting ? 0.7 : 1 }}
              onClick={handleSubmit}
              disabled={submitting}
            >
              {submitting
                ? '⏳ Adding member...'
                : <><Icon d={ICONS.check} size={14} /> Add to family tree</>
              }
            </button>
          )}
        </div>
      </div>
    </main>
  );
}

// ── Reusable sub-components ───────────────────────────────────

function SectionHead({ icon, title }) {
  return (
    <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'18px',
      paddingBottom:'12px', borderBottom:'1px solid #F3F4F6' }}>
      <span style={{ color:'#1A7A4C' }}><Icon d={icon} size={16} /></span>
      <span style={{ fontSize:'14px', fontWeight:600, color:'#0D2B55' }}>{title}</span>
    </div>
  );
}

function Field({ label, error, children }) {
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:'5px' }}>
      <label style={S.label}>{label}</label>
      {children}
      {error && <span style={{ fontSize:'11px', color:'#EF4444' }}>{error}</span>}
    </div>
  );
}

function ReviewSection({ title, children }) {
  return (
    <div style={S.reviewCard}>
      <p style={S.reviewTitle}>{title}</p>
      {children.map(({ l, v }) => (
        <div key={l} style={S.reviewRow}>
          <span style={{ color:'#9CA3AF' }}>{l}</span>
          <span style={{ color:'#374151', fontWeight:500, textAlign:'right', maxWidth:'55%' }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────
const S = {
  main:          { padding:'22px 24px', background:'#F7F8FA', minHeight:'100vh' },
  pageHeader:    { display:'flex', justifyContent:'space-between', alignItems:'flex-end', marginBottom:'20px' },
  pageTitle:     { fontSize:'20px', fontWeight:600, color:'#0D2B55' },
  pageSub:       { fontSize:'13px', color:'#9CA3AF', marginTop:'3px' },
  stepper:       { display:'flex', alignItems:'center', gap:'0', marginBottom:'22px' },
  stepItem:      { display:'flex', alignItems:'center', gap:'8px', flexShrink:0 },
  stepCircle:    { width:'30px', height:'30px', borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'12px', fontWeight:600, flexShrink:0, transition:'background 0.2s' },
  stepLine:      { flex:1, height:'1px', margin:'0 10px', transition:'background 0.2s' },
  card:          { background:'#fff', border:'1px solid #E8E9EC', borderRadius:'12px', padding:'24px', maxWidth:'740px' },
  grid2:         { display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px' },
  label:         { fontSize:'12px', fontWeight:500, color:'#374151' },
  input:         { padding:'10px 12px', border:'1px solid #E8E9EC', borderRadius:'8px', fontSize:'14px', color:'#111', outline:'none', fontFamily:'inherit', width:'100%', boxSizing:'border-box' },
  btnPrimary:    { background:'#0D2B55', color:'#fff', border:'none', padding:'9px 18px', borderRadius:'8px', fontSize:'13px', fontWeight:500, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', fontFamily:'inherit' },
  btnSecondary:  { background:'#fff', color:'#374151', border:'1px solid #E8E9EC', padding:'8px 14px', borderRadius:'8px', fontSize:'13px', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', fontFamily:'inherit' },
  navRow:        { display:'flex', justifyContent:'space-between', marginTop:'28px', paddingTop:'20px', borderTop:'1px solid #F3F4F6' },
  infoBox:       { background:'#F0F9FF', border:'1px solid #BAE6FD', borderRadius:'8px', padding:'12px 14px', fontSize:'13px', color:'#0369A1', marginTop:'16px', lineHeight:'1.6' },
  successPreview:{ background:'#EDF7F2', border:'1px solid #A7F3D0', borderRadius:'8px', padding:'12px 14px', fontSize:'13px', color:'#065F46', marginBottom:'14px', display:'flex', alignItems:'flex-start', gap:'8px', lineHeight:'1.6' },
  warningBox:    { background:'#FFFBEB', border:'1px solid #FDE68A', borderRadius:'8px', padding:'12px 14px', fontSize:'12px', color:'#92400E', marginTop:'16px' },
  errorBox:      { background:'#FEF2F2', border:'1px solid #FCA5A5', borderRadius:'8px', padding:'12px 14px', fontSize:'13px', color:'#DC2626', marginBottom:'14px' },
  errorText:     { color:'#DC2626', fontSize:'12px', marginTop:'8px' },
  retryButton:   { background:'transparent', border:'none', color:'#0D2B55', textDecoration:'underline', fontWeight:600, padding:0 },
  photoCircle:   { width:'80px', height:'80px', borderRadius:'50%', background:'#F3F4F6', border:'2px dashed #D1D5DB', display:'flex', alignItems:'center', justifyContent:'center', overflow:'hidden', flexShrink:0 },
  photoImg:      { width:'100%', height:'100%', objectFit:'cover' },
  uploadBtn:     { display:'inline-block', padding:'8px 16px', background:'#fff', border:'1px solid #E8E9EC', borderRadius:'8px', fontSize:'13px', color:'#374151', cursor:'pointer', fontWeight:500, fontFamily:'inherit' },
  reviewGrid:    { display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', marginBottom:'16px' },
  reviewCard:    { background:'#F9FAFB', borderRadius:'8px', padding:'14px', border:'1px solid #E8E9EC' },
  reviewTitle:   { fontSize:'12px', fontWeight:600, color:'#0D2B55', marginBottom:'10px' },
  reviewRow:     { display:'flex', justifyContent:'space-between', fontSize:'12px', padding:'4px 0', borderBottom:'1px solid #F3F4F6' },
  successWrap:   { maxWidth:'420px', margin:'80px auto', textAlign:'center' },
  successCircle: { width:'72px', height:'72px', borderRadius:'50%', background:'#EDF7F2', border:'2px solid #1A7A4C', display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 20px', color:'#1A7A4C' },
  successTitle:  { fontSize:'20px', fontWeight:600, color:'#0D2B55', marginBottom:'8px' },
  successSub:    { fontSize:'13px', color:'#6B7280', marginBottom:'28px', lineHeight:'1.6' },
};