import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { completeOnboarding, listMyOrgInvites, PROJECT_TYPES, type Profile, type ProjectType } from '../../lib/api';
import { useLoad } from '../../app/ui';
import { useSession } from '../../app/session/useSession';
import { ROLE_LABELS } from '../../app/shells/Shells';
import { errorText } from '../auth/ui';
import { MATERIALS, RULES, type OnboardingData } from './onboardingFields';
import '../auth/auth.css';

const TYPE_LABELS: Record<ProjectType, string> = { window: 'Windows', door: 'Doors', stairs: 'Stairs', glass: 'Glass' };
const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Onboarding form: the role's questions, saved with completeOnboarding (admins get an email). */
function OnboardingForm({ profile, onDone, onCancel }: { profile: Profile; onDone: () => Promise<unknown>; onCancel?: () => void }) {
  const role = profile.role === 'admin' ? 'client' : profile.role;
  const rules = RULES[role];
  const d = (profile.data ?? {}) as OnboardingData;
  const [name, setName] = useState(profile.full_name ?? '');
  const [company, setCompany] = useState(profile.company_name ?? '');
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [types, setTypes] = useState<ProjectType[]>(d.project_types ?? []);
  const [materials, setMaterials] = useState<string[]>(d.materials ?? []);
  const [area, setArea] = useState(d.service_area ?? '');
  const [website, setWebsite] = useState(d.website ?? '');
  const [license, setLicense] = useState(d.license_number ?? '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problems = {
    name: name.trim().length < 2 ? 'Enter your name.' : null,
    company: rules.companyRequired && !company.trim() ? 'Enter your company name.' : null,
    types: rules.typesRequired && !types.length ? 'Pick at least one.' : null,
    materials: rules.materials && !materials.length ? 'Pick at least one.' : null,
  };
  const ok = !Object.values(problems).some(Boolean);
  const show = (k: keyof typeof problems) => (tried ? problems[k] : null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    const data: OnboardingData = {
      ...(rules.typesLabel ? { project_types: types } : {}),
      ...(rules.materials ? { materials } : {}),
      service_area: area.trim() || undefined,
      website: website.trim() || undefined,
      ...(rules.license ? { license_number: license.trim() || undefined } : {}),
    };
    try {
      await completeOnboarding({
        full_name: name.trim(),
        company_name: company.trim() || undefined,
        phone: phone.trim() || undefined,
        data: JSON.parse(JSON.stringify(data)) as Record<string, unknown>,
      });
      await onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form className="au" onSubmit={save} aria-labelledby="ob-title" noValidate>
      <div>
        <div className="kicker">{ROLE_LABELS[role]} account · step 1 of 2</div>
        <h1 id="ob-title" className="disp" style={{ fontSize: 36, marginTop: 8 }}>
          Tell us about you
        </h1>
        <p className="muted" style={{ marginTop: 10 }}>
          An admin reads this before approving your account.
        </p>
      </div>
      <label className="au-field">
        Your name
        <input className={`au-input${show('name') ? ' bad' : ''}`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        {show('name') && <span className="au-hint">{show('name')}</span>}
      </label>
      <label className="au-field">
        Company{rules.companyRequired ? '' : ' (optional)'}
        <input className={`au-input${show('company') ? ' bad' : ''}`} value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" />
        {show('company') && <span className="au-hint">{show('company')}</span>}
      </label>
      <label className="au-field">
        Phone (optional)
        <input className="au-input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
      </label>
      {rules.typesLabel && (
        <fieldset>
          <legend>
            {rules.typesLabel}
            {rules.typesRequired ? '' : ' (optional)'}
          </legend>
          <div className="au-opts">
            {PROJECT_TYPES.map((t) => (
              <label key={t} className={`au-opt${types.includes(t) ? ' on' : ''}`}>
                <input type="checkbox" checked={types.includes(t)} onChange={() => setTypes((l) => toggle(l, t))} />
                {TYPE_LABELS[t]}
              </label>
            ))}
          </div>
          {show('types') && <span className="au-hint">{show('types')}</span>}
        </fieldset>
      )}
      {rules.materials && (
        <fieldset>
          <legend>What do you sell?</legend>
          <div className="au-opts">
            {MATERIALS.map((m) => (
              <label key={m} className={`au-opt${materials.includes(m) ? ' on' : ''}`}>
                <input type="checkbox" checked={materials.includes(m)} onChange={() => setMaterials((l) => toggle(l, m))} />
                {m}
              </label>
            ))}
          </div>
          {show('materials') && <span className="au-hint">{show('materials')}</span>}
        </fieldset>
      )}
      {rules.serviceArea && (
        <label className="au-field">
          {rules.serviceArea} (optional)
          <input className="au-input" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Phoenix metro" />
        </label>
      )}
      {rules.license && (
        <label className="au-field">
          Contractor license number (optional)
          <input className="au-input" value={license} onChange={(e) => setLicense(e.target.value)} />
        </label>
      )}
      {role !== 'client' && (
        <label className="au-field">
          Website (optional)
          <input className="au-input" type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
        </label>
      )}
      {error && (
        <div className="au-err" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="au-btn primary" disabled={busy}>
        {busy ? 'Saving…' : profile.onboarded ? 'Save changes' : 'Send for approval'}
      </button>
      {onCancel && (
        <button type="button" className="au-link" onClick={onCancel}>
          Cancel
        </button>
      )}
    </form>
  );
}

/**
 * /pending: signed-in users who are not approved. Not onboarded → the form;
 * onboarded → waiting (checks every 30 s, so approval moves them on); suspended → notice.
 */
/** A pending user who was invited to a vendor team can join it instead of waiting for approval. */
function InviteBanner() {
  const { data } = useLoad(() => listMyOrgInvites(), []);
  if (!data?.length) return null;
  return (
    <div className="banner banner--info" role="status">
      <span>
        You’re invited to join <b>{data[0]!.org_name}</b>
        {data.length > 1 ? ` and ${data.length - 1} more` : ''}. Joining puts you on their team; an admin still approves your account.
      </span>
      <Link className="btn" to="/join">
        See the invite
      </Link>
    </div>
  );
}

export default function PendingPage() {
  const { profile, refresh } = useSession();
  const [editing, setEditing] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!profile?.onboarded || profile.status !== 'pending') return;
    const t = setInterval(() => void refresh(), 30_000);
    return () => clearInterval(t);
  }, [profile?.onboarded, profile?.status, refresh]);

  if (!profile) return null;

  if (profile.status === 'suspended') {
    return (
      <section className="au" aria-labelledby="pd-title">
        <h1 id="pd-title" className="disp" style={{ fontSize: 36 }}>
          Your account is suspended
        </h1>
        <div className="au-err">An admin suspended this account, so you can’t submit, propose or bid. Contact the Plan-n-Bid admin if you think this is a mistake.</div>
      </section>
    );
  }

  if (!profile.onboarded || editing) {
    return <OnboardingForm profile={profile} onDone={() => refresh().then(() => setEditing(false))} onCancel={editing ? () => setEditing(false) : undefined} />;
  }

  return (
    <section className="au" aria-labelledby="pd-title">
      <InviteBanner />
      <div>
        <div className="kicker">{ROLE_LABELS[profile.role]} account · step 2 of 2</div>
        <h1 id="pd-title" className="disp" style={{ fontSize: 36, marginTop: 8 }}>
          Waiting for approval
        </h1>
        <p className="lede">
          Thanks, {profile.full_name?.split(/\s+/)[0] || 'there'}. An admin has your details and will approve your account. We’ll email <b>{profile.email}</b> when
          it’s done.
        </p>
      </div>
      <div className="au-ok">This page moves on by itself once you’re approved.</div>
      <button
        type="button"
        className="au-btn"
        disabled={checking}
        onClick={() => {
          setChecking(true);
          void refresh().finally(() => setChecking(false));
        }}
      >
        {checking ? 'Checking…' : 'Check now'}
      </button>
      <button type="button" className="au-link" onClick={() => setEditing(true)}>
        Edit my details
      </button>
    </section>
  );
}
