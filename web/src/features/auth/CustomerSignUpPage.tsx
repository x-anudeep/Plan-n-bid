import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isMockMode } from '../../app/api/client';
import { isApiError } from '../../app/api/errors';
import { useSession } from '../../app/session/useSession';
import { authApi, emailHint, PERSONAS, type Persona } from './api';
import { DevOnly, errorText, useFabricator } from './ui';
import './auth.css';

type Step = 'email' | 'login' | 'code' | 'done';

const PERSONAL_HINT = 'Use your company email, so your team can share quotations.';
const loadFabricator = () => authApi.fabricator();

/**
 * Customer sign-up and sign-in with a 6-digit email code (handoff CustSignUp).
 * Sign up: work email + "Which best describes you?" → code → "You're signed up."
 * Sign in: email → code. Customers can never pick a staff role here.
 */
export default function CustomerSignUpPage() {
  const fabInfo = useFabricator(loadFabricator);
  const fabName = fabInfo?.name ?? 'your fabricator';
  const [step, setStep] = useState<Step>('email');
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [email, setEmail] = useState('');
  const [persona, setPersona] = useState<Persona | ''>('');
  const [code, setCode] = useState('');
  const [company, setCompany] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const { refresh } = useSession();
  const navigate = useNavigate();

  const emHint = error && step !== 'code' ? error : emailHint(email, PERSONAL_HINT);
  const emailOk = email.length > 0 && !emailHint(email, PERSONAL_HINT);
  const canSign = mode === 'login' ? emailOk : emailOk && Boolean(persona);

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!canSign || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await authApi.customerLogin(email.trim());
      else await authApi.customerSignup(email.trim(), persona as Persona);
      setCode('');
      setResent(false);
      setStep('code');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await authApi.verifyCode(email.trim(), code);
      if (r.is_new) {
        // Show "You're signed up." first; the session loads when they continue.
        setCompany(r.company.name);
        setStep('done');
        setBusy(false);
      } else {
        await refresh(); // the auth shell sends them to /customer
      }
    } catch (err) {
      setError(isApiError(err) && err.code === 'code_locked' ? 'Too many wrong tries. Send a new code.' : errorText(err));
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      await authApi.resendCode(email.trim());
      setCode('');
      setResent(true);
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (fabInfo?.customer_portal === false) {
    return (
      <section className="au" aria-labelledby="cs-title">
        <h1 id="cs-title" className="disp">
          {fabName} doesn’t use the customer portal.
        </h1>
        <p className="lede muted">Contact them directly to send plans or ask for a quotation.</p>
        <p className="muted small">
          Work at {fabName}? <Link to="/signin">Staff sign-in</Link>.
        </p>
      </section>
    );
  }

  const stepLabel = step === 'done' ? 'Account created' : mode === 'login' ? 'Sign in' : `Sign up · ${step === 'code' ? 2 : 1} of 2`;

  return (
    <div className="au au--wide">
      <span className="kicker">{stepLabel}</span>

      {(step === 'email' || step === 'login') && (
        <form className="au" onSubmit={start} noValidate aria-labelledby="cs-title">
          {mode === 'signup' ? (
            <>
              <h1 id="cs-title" className="disp">
                Get stair and rail quotations from {fabName}.
              </h1>
              <p className="lede muted">Sign up with your work email. It’s free and takes a minute.</p>
            </>
          ) : (
            <>
              <h1 id="cs-title" className="disp">
                Sign in to see your quotations.
              </h1>
              <p className="lede muted">We’ll email you a 6-digit code.</p>
            </>
          )}
          <label className="au-field">
            Work email
            <input
              className={`au-input${emHint ? ' bad' : ''}`}
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              placeholder="you@company.com"
              autoComplete="email"
              aria-invalid={Boolean(emHint)}
            />
            {emHint && <span className="au-hint">{emHint}</span>}
          </label>
          {mode === 'signup' && (
            <fieldset>
              <legend>Which best describes you?</legend>
              <div className="au-opts">
                {PERSONAS.map((p) => (
                  <label key={p.value} className={`au-opt${persona === p.value ? ' on' : ''}`}>
                    <input type="radio" name="persona" value={p.value} checked={persona === p.value} onChange={() => setPersona(p.value)} />
                    {p.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <button type="submit" className="au-btn primary" aria-disabled={!canSign || busy} disabled={busy}>
            {busy ? 'Sending…' : mode === 'signup' ? 'Sign up' : 'Email me a code'}
          </button>
          {mode === 'signup' ? (
            <p className="muted small">
              By signing up you agree to the terms and privacy policy. Already have an account?{' '}
              <button
                type="button"
                className="au-link inline"
                onClick={() => {
                  setMode('login');
                  setStep('login');
                  setError(null);
                }}
              >
                Sign in
              </button>
            </p>
          ) : (
            <p className="muted small">
              New here?{' '}
              <button
                type="button"
                className="au-link inline"
                onClick={() => {
                  setMode('signup');
                  setStep('email');
                  setError(null);
                }}
              >
                Sign up
              </button>
              . Work at {fabName}? <Link to="/signin">Staff sign-in</Link>.
            </p>
          )}
        </form>
      )}

      {step === 'code' && (
        <form className="au" onSubmit={verify} aria-labelledby="cs-title">
          <h1 id="cs-title" className="disp">
            Check your email.
          </h1>
          <p className="lede">
            {mode === 'login' ? (
              <>
                If <b>{email.trim()}</b> has an account, we sent it a 6-digit code.
              </>
            ) : (
              <>
                We sent a 6-digit code to <b>{email.trim()}</b>.
              </>
            )}
          </p>
          <label className="au-field">
            Code
            <input
              className="au-input code"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="000000"
              autoComplete="one-time-code"
              aria-invalid={Boolean(error)}
            />
          </label>
          {error && (
            <div className="au-err" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="au-btn primary" aria-disabled={code.length !== 6 || busy} disabled={busy}>
            {busy ? 'Checking…' : 'Verify email'}
          </button>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <button type="button" className="au-link" onClick={() => void resend()}>
              Send a new code
            </button>
            <button
              type="button"
              className="au-link"
              onClick={() => {
                setStep(mode === 'login' ? 'login' : 'email');
                setCode('');
                setError(null);
              }}
            >
              Use a different email
            </button>
          </div>
          {resent && (
            <div className="au-toast" role="status">
              New code sent. It’s good for 10 minutes.
            </div>
          )}
          <DevOnly>
            <span>Mock mode: the code is 123456.</span>
            {isMockMode() && (
              <button type="button" className="btn" onClick={() => setCode('123456')}>
                Fill the code
              </button>
            )}
          </DevOnly>
        </form>
      )}

      {step === 'done' && (
        <section className="au" aria-labelledby="cs-title">
          <h1 id="cs-title" className="disp">
            You’re signed up.
          </h1>
          <p className="lede">
            Your account for <b>{company}</b> is ready. {fabName}’s quotations for you will show up in your portal.
          </p>
          <div className="au-toast">Signed in as {email.trim()}</div>
          <button
            type="button"
            className="au-btn primary"
            onClick={() => {
              void refresh().then(() => navigate('/customer', { replace: true }));
            }}
          >
            Go to my quotations
          </button>
        </section>
      )}

      {step !== 'done' && (
        <aside className="au-why" aria-label="With an account you can">
          <div className="au-sheet">
            <span>With an account you can</span>
            <span>Free</span>
          </div>
          {[
            'Send full drawing sets. We find the stairs and rails.',
            'Check what we found before we price it.',
            "Answer your estimator's questions in one place.",
            'Accept, ask for a revision, or decline online.',
          ].map((t, i) => (
            <div key={t} className="row">
              <span className="n">{String(i + 1).padStart(2, '0')}</span>
              <span>{t}</span>
            </div>
          ))}
          <p className="muted small" style={{ marginTop: 16 }}>
            {fabName} never shares your drawings. Government or restricted projects are handled by staff only.
          </p>
        </aside>
      )}
    </div>
  );
}
