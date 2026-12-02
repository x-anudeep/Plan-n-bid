import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '../../app/session/useSession';
import { authApi, EMAIL_RE } from './api';
import { mockLinkHelper } from './mockHelpers';
import { DevOnly, MicrosoftMark, errorText } from './ui';
import './auth.css';

type State = 'start' | 'sent' | 'blocked' | 'timeout' | 'opening' | 'link_failed';

/** One request per link token, even if React runs the effect twice. */
const consuming = new Map<string, Promise<unknown>>();

/**
 * Staff sign-in (handoff StaffSignIn). States: Sign in · Link sent · Not invited ·
 * Signed out (idle). `?link=` opens an emailed link; `?error=not_invited` and
 * `?reason=timeout` show those states. Once signed in, the auth shell sends the
 * user to their home (or `?next=`).
 */
export default function SignInPage() {
  const [params, setParams] = useSearchParams();
  const link = params.get('link');
  const initial: State = link ? 'opening' : params.get('error') === 'not_invited' ? 'blocked' : params.get('reason') === 'timeout' ? 'timeout' : 'start';
  const [state, setState] = useState<State>(initial);
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sso, setSso] = useState<string | null>(null);
  const { refresh } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    if (!link) return;
    let p = consuming.get(link);
    if (!p) {
      p = authApi.consumeLink(link);
      consuming.set(link, p);
    }
    let live = true;
    p.then(
      () => {
        // Drop the token from the address bar, then load the session (the shell redirects).
        const next = new URLSearchParams(params);
        next.delete('link');
        setParams(next, { replace: true });
        void refresh();
      },
      (e) => {
        if (!live) return;
        setError(errorText(e));
        setState('link_failed');
      },
    );
    return () => {
      live = false;
    };
    // Only when the link changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  async function sendLink(e?: FormEvent) {
    e?.preventDefault();
    if (!EMAIL_RE.test(email.trim())) {
      setBad(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await authApi.sendLink(email.trim());
      setState('sent');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const toStart = () => {
    setError(null);
    setSso(null);
    setState('start');
    if (params.size) setParams({}, { replace: true });
  };

  if (state === 'opening') {
    return (
      <section className="au" aria-busy="true">
        <h1 className="disp">Signing you in…</h1>
      </section>
    );
  }

  if (state === 'link_failed') {
    return (
      <section className="au" aria-labelledby="si-title">
        <h1 id="si-title" className="disp">
          That link didn’t work
        </h1>
        <div className="au-err" role="alert">
          {error}
        </div>
        <button type="button" className="au-btn primary" onClick={toStart}>
          Send a new link
        </button>
      </section>
    );
  }

  if (state === 'sent') {
    return (
      <section className="au" aria-labelledby="si-title">
        <div>
          <h1 id="si-title" className="disp" style={{ fontSize: 36 }}>
            Check your email
          </h1>
          <p className="muted" style={{ marginTop: 10 }}>
            If <b style={{ color: 'var(--ink)' }}>{email.trim()}</b> is on your team, we sent it a sign-in link. It works once and expires in 15 minutes.
          </p>
        </div>
        <div className="au-ok">
          Open the email on this device and click <b>Sign in to PLAN N BID</b>.
        </div>
        <DevOnly>{mockLinkHelper(navigate)}</DevOnly>
        <button type="button" className="au-link" onClick={toStart}>
          Use a different email
        </button>
      </section>
    );
  }

  if (state === 'blocked') {
    return (
      <section className="au" aria-labelledby="si-title">
        <div>
          <h1 id="si-title" className="disp" style={{ fontSize: 36 }}>
            You’re not on the team yet
          </h1>
          <p className="muted" style={{ marginTop: 10 }}>
            {email ? (
              <>
                <b style={{ color: 'var(--ink)' }}>{email}</b> hasn’t been invited to this PLAN N BID workspace.
              </>
            ) : (
              'This account hasn’t been invited to this PLAN N BID workspace.'
            )}
          </p>
        </div>
        <div className="au-err">Ask your admin to invite you. If you’re a customer, use the customer portal instead.</div>
        <Link className="au-btn" to="/customer/signup">
          Go to the customer portal
        </Link>
        <button type="button" className="au-link" onClick={toStart}>
          Try another account
        </button>
      </section>
    );
  }

  if (state === 'timeout') {
    return (
      <section className="au" aria-labelledby="si-title">
        <div>
          <h1 id="si-title" className="disp" style={{ fontSize: 36 }}>
            Signed out
          </h1>
          <p className="muted" style={{ marginTop: 10 }}>
            This shop tablet signs out after 30 minutes without use, so nobody else works under your name.
          </p>
        </div>
        <button type="button" className="au-btn primary" onClick={toStart}>
          Sign in again
        </button>
        <button type="button" className="au-link" onClick={toStart}>
          Sign in as someone else
        </button>
      </section>
    );
  }

  return (
    <form className="au" aria-labelledby="si-title" onSubmit={sendLink} noValidate>
      <div>
        <div className="kicker">Team sign-in</div>
        <h1 id="si-title" className="disp" style={{ fontSize: 40, marginTop: 8 }}>
          Sign in
        </h1>
        <p className="muted" style={{ marginTop: 10 }}>
          Use your work account.
        </p>
      </div>
      <button type="button" className="au-btn primary" onClick={() => setSso('Microsoft')}>
        <MicrosoftMark />
        Continue with Microsoft
      </button>
      <button type="button" className="au-btn" onClick={() => setSso('Google')}>
        <span style={{ font: '700 17px var(--disp)' }} aria-hidden="true">
          G
        </span>
        Continue with Google
      </button>
      {sso && (
        <div className="au-err" role="status">
          Sign-in with {sso} is coming soon. For now, use an email link below.
        </div>
      )}
      <div className="au-or">or, if you don’t have a company account</div>
      <label className="au-field">
        Email
        <input
          className={`au-input${bad ? ' bad' : ''}`}
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setBad(false);
          }}
          placeholder="name@company.com"
          autoComplete="email"
          aria-invalid={bad}
        />
        {bad && <span className="au-hint">Enter an email like you@company.com.</span>}
      </label>
      {error && (
        <div className="au-err" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="au-btn" disabled={busy}>
        {busy ? 'Sending…' : 'Email me a sign-in link'}
      </button>
      <p className="small muted">
        Only people invited by an admin can sign in. Customers sign in on the <Link to="/customer/signup">customer portal</Link>. New fabricator?{' '}
        <Link to="/signup">Create a workspace</Link>.
      </p>
    </form>
  );
}
