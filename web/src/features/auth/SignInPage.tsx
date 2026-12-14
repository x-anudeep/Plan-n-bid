import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { sendEmailCode } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { CodeStep } from './CodeStep';
import { EMAIL_RE, errorText } from './ui';
import './auth.css';

/**
 * Sign-in for every role (handoff StaffSignIn layout): email → 6-digit code.
 * Once signed in, the auth shell sends the user to `?next=` or their home.
 */
export default function SignInPage() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { refresh } = useSession();
  const addr = email.trim().toLowerCase();

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!EMAIL_RE.test(addr)) {
      setBad(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendEmailCode(addr);
      setStep('code');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'code') {
    return (
      <CodeStep
        email={addr}
        resend={() => sendEmailCode(addr)}
        onVerified={() => refresh().then(() => undefined)}
        onChangeEmail={() => setStep('email')}
      />
    );
  }

  return (
    <form className="au" aria-labelledby="si-title" onSubmit={send} noValidate>
      <div>
        <div className="kicker">Plan-n-Bid</div>
        <h1 id="si-title" className="disp" style={{ fontSize: 40, marginTop: 8 }}>
          Sign in
        </h1>
        <p className="muted" style={{ marginTop: 10 }}>
          We&apos;ll email you a 6-digit code. No password needed.
        </p>
      </div>
      <label className="au-field">
        Email
        <input
          className={`au-input${bad ? ' bad' : ''}`}
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setBad(false);
            setError(null);
          }}
          placeholder="name@company.com"
          autoComplete="email"
          autoFocus
          aria-invalid={bad}
        />
        {bad && <span className="au-hint">Enter an email like you@company.com.</span>}
      </label>
      {error && (
        <div className="au-err" role="alert">
          {error}
          {/sign up/i.test(error) && (
            <>
              {' '}
              <Link to={`/signup?email=${encodeURIComponent(addr)}`}>Create an account</Link>.
            </>
          )}
        </div>
      )}
      <button type="submit" className="au-btn primary" disabled={busy}>
        {busy ? 'Sending…' : 'Email me a code'}
      </button>
      <p className="small muted">
        New to Plan-n-Bid? <Link to="/signup">Create an account</Link>.
      </p>
    </form>
  );
}
