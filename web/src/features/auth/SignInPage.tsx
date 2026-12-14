import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { requestPasswordReset, sendEmailCode, signIn } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { CodeStep } from './CodeStep';
import { EMAIL_RE, errorText } from './ui';
import './auth.css';

type Method = 'code' | 'password';

/**
 * Sign-in for every role (handoff StaffSignIn layout). Two ways in:
 * "Email link" (default; works for everyone) and "Password" (for users who set one).
 * Once signed in, the auth shell sends the user to `?next=` or their home.
 */
export default function SignInPage() {
  const [params, setParams] = useSearchParams();
  const method: Method = params.get('method') === 'password' ? 'password' : 'code';
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { refresh } = useSession();
  const addr = email.trim().toLowerCase();

  function choose(m: Method) {
    setError(null);
    setNotice(null);
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (m === 'password') n.set('method', 'password');
      else n.delete('method');
      return n;
    }, { replace: true });
  }

  /** Runs `fn` with the email checked, busy state and readable errors. */
  async function withEmail(fn: () => Promise<void>) {
    if (!EMAIL_RE.test(addr)) {
      setBad(true);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (method === 'code') {
      void withEmail(async () => {
        await sendEmailCode(addr);
        setStep('code');
      });
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    void withEmail(async () => {
      await signIn(addr, password);
      await refresh();
    });
  }

  function forgot() {
    void withEmail(async () => {
      await requestPasswordReset(addr);
      setNotice(`If ${addr} has an account, we've emailed a link to set a new password. It works once and expires in an hour.`);
    });
  }

  if (method === 'code' && step === 'code') {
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
    <form className="au" aria-labelledby="si-title" onSubmit={submit} noValidate>
      <div>
        <div className="kicker">Plan-n-Bid</div>
        <h1 id="si-title" className="disp" style={{ fontSize: 40, marginTop: 8 }}>
          Sign in
        </h1>
        <p className="muted" style={{ marginTop: 10 }}>
          {method === 'code' ? "We'll email you a sign-in link. No password needed." : 'Use the password you set in your account menu.'}
        </p>
      </div>

      <div className="au-tabs" role="tablist" aria-label="Sign-in method">
        <button type="button" role="tab" aria-selected={method === 'code'} onClick={() => choose('code')}>
          Email link
        </button>
        <button type="button" role="tab" aria-selected={method === 'password'} onClick={() => choose('password')}>
          Password
        </button>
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
          autoComplete={method === 'password' ? 'username' : 'email'}
          autoFocus
          aria-invalid={bad}
        />
        {bad && <span className="au-hint">Enter an email like you@company.com.</span>}
      </label>

      {method === 'password' && (
        <label className="au-field">
          Password
          <input
            className="au-input"
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(null);
            }}
            autoComplete="current-password"
          />
        </label>
      )}
      {method === 'password' && (
        <button type="button" className="au-link inline" onClick={forgot} disabled={busy}>
          Forgot password?
        </button>
      )}

      {notice && (
        <div className="au-toast" role="status">
          {notice}
        </div>
      )}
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
        {method === 'code' ? (busy ? 'Sending…' : 'Email me a sign-in link') : busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p className="small muted">
        New to Plan-n-Bid? <Link to="/signup">Create an account</Link>.
      </p>
    </form>
  );
}
