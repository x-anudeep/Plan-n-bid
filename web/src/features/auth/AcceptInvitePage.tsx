import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { postLoginPath } from '../../app/session/redirects';
import { useSession } from '../../app/session/useSession';
import { authApi, type InviteInfo } from './api';
import { errorText, initials } from './ui';
import './auth.css';

function expiresIn(iso: string): string {
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  return days <= 1 ? 'expires within a day' : `expires in ${days} days`;
}
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Accept invite (handoff StaffSignIn · Accept invite). `/accept-invite?token=…` from the invite email. */
export default function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [error, setError] = useState<string | null>(token ? null : 'This invite link is missing its code. Open the link from your email again.');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const { refresh } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    if (!token) return;
    let live = true;
    authApi.lookupInvite(token).then(
      (i) => live && setInvite(i),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [token]);

  async function accept(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authApi.acceptInvite(token, name.trim() || undefined);
      const s = await refresh();
      navigate(s ? postLoginPath(s) : '/signin', { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (error && !invite) {
    return (
      <section className="au" aria-labelledby="ai-title">
        <h1 id="ai-title" className="disp" style={{ fontSize: 36 }}>
          This invite can’t be used
        </h1>
        <div className="au-err" role="alert">
          {error}
        </div>
        <Link className="au-btn" to="/signin">
          Go to sign in
        </Link>
      </section>
    );
  }

  if (!invite) {
    return (
      <section className="au" aria-busy="true">
        <p className="muted">Loading your invite…</p>
      </section>
    );
  }

  const roles = invite.role_labels.join(' / ') || invite.roles.join(' / ');
  return (
    <form className="au" aria-labelledby="ai-title" onSubmit={accept}>
      <div>
        <div className="kicker">Invitation</div>
        <h1 id="ai-title" className="disp" style={{ fontSize: 36, marginTop: 8 }}>
          Join {invite.tenant.name} on PLAN N BID
        </h1>
      </div>
      <div className="au-inv">
        <span className="au-av" aria-hidden="true">
          {initials(invite.invited_by) || '✉'}
        </span>
        <span>
          {invite.invited_by ? <b>{invite.invited_by}</b> : 'An admin'} invited <b>{invite.email}</b> as <b>{roles}</b>.
          <span className="small muted" style={{ display: 'block' }}>
            Invite sent {shortDate(invite.invited_at)} · {expiresIn(invite.expires_at)}
          </span>
        </span>
      </div>
      <label className="au-field">
        Your name <span className="muted small">(optional)</span>
        <input className="au-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="First L." />
      </label>
      {error && (
        <div className="au-err" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="au-btn primary" disabled={busy}>
        {busy ? 'Joining…' : 'Accept and continue'}
      </button>
      <p className="small muted">
        You’ll sign in as {invite.email}. Next time, use “Email me a sign-in link” on the sign-in page.
      </p>
    </form>
  );
}
