import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi, emailHint } from './api';
import { mockLinkHelper } from './mockHelpers';
import { DevOnly, errorText } from './ui';
import './auth.css';

/** Workspace sign-up (handoff SignUpSimple): work email → "Check your email". */
export default function SignUpPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const navigate = useNavigate();

  const hint = error ?? emailHint(email, 'Use your company email, not a personal one.');
  const ok = email.length > 0 && !emailHint(email, 'x');

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.sendLink(email.trim(), true);
      if (sent) setResent(true);
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <section className="au" aria-labelledby="su-title">
        <h1 id="su-title" className="disp">
          Check your email.
        </h1>
        <p className="lede">
          We sent a sign-in link to <b>{email.trim()}</b>. Open it on this device to continue.
        </p>
        <p className="muted small">
          Nothing yet? Check spam, or{' '}
          <button type="button" className="au-link inline" onClick={() => void send()} disabled={busy}>
            send it again
          </button>
          .
        </p>
        {resent && <div className="au-toast" role="status">Sent a new link. It works once and expires in 15 minutes.</div>}
        {error && <div className="au-err" role="alert">{error}</div>}
        <DevOnly>{mockLinkHelper(navigate)}</DevOnly>
        <button
          type="button"
          className="au-link"
          onClick={() => {
            setSent(false);
            setResent(false);
          }}
        >
          Use a different email
        </button>
      </section>
    );
  }

  return (
    <form className="au" aria-labelledby="su-title" onSubmit={send} noValidate>
      <h1 id="su-title" className="disp">
        Get started with your work email.
      </h1>
      <p className="muted" style={{ margin: 0 }}>
        We’ll email you a sign-in link, then ask a few questions about your company (what you do, your team, the portals you need) and set
        PLAN N BID up to match. You only answer them once.
      </p>
      <label className="au-field">
        Work email
        <input
          className={`au-input${hint ? ' bad' : ''}`}
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          placeholder="you@company.com"
          autoComplete="email"
          aria-invalid={Boolean(hint)}
          aria-describedby={hint ? 'su-hint' : undefined}
        />
        {hint && (
          <span id="su-hint" className="au-hint">
            {hint}
          </span>
        )}
      </label>
      <button type="submit" className="au-btn primary" aria-disabled={!ok || busy} disabled={busy}>
        {busy ? 'Sending…' : 'Continue'}
      </button>
      <p className="muted small" style={{ textAlign: 'center' }}>
        Already have a workspace? <Link to="/signin">Sign in</Link>
      </p>
    </form>
  );
}
