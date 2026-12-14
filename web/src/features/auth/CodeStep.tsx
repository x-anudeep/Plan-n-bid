import { useState, type FormEvent, type ReactNode } from 'react';
import { verifyEmailCode } from '../../lib/api';
import { errorText } from './ui';

type Props = {
  email: string;
  /** Sends a new code (same call that sent the first one). */
  resend: () => Promise<void>;
  /** Called once the code is verified (Supabase now has a session). */
  onVerified: () => void | Promise<void>;
  onChangeEmail: () => void;
  title?: string;
  lede?: ReactNode;
};

/**
 * "Check your email" (handoff CustSignUp code step). The email holds a sign-in link (Supabase free plan:
 * default template) or a 6-digit code (custom template): opening the link signs this tab in too.
 */
export function CodeStep({ email, resend, onVerified, onChangeEmail, title = 'Check your email.', lede }: Props) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email, code);
      await onVerified();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  async function again() {
    setError(null);
    setResent(false);
    try {
      await resend();
      setCode('');
      setResent(true);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <form className="au" onSubmit={verify} aria-labelledby="code-title">
      <h1 id="code-title" className="disp">
        {title}
      </h1>
      <p className="lede">
        {lede ?? (
          <>
            We emailed a sign-in link to <b>{email}</b>. Open it in this browser and you&apos;re in. If the email shows a 6-digit
            code instead, enter it below.
          </>
        )}
      </p>
      <label className="au-field">
        Code (if your email has one)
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
          autoFocus
          aria-invalid={Boolean(error)}
        />
      </label>
      {error && (
        <div className="au-err" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="au-btn primary" aria-disabled={code.length !== 6 || busy} disabled={busy}>
        {busy ? 'Checking…' : 'Continue'}
      </button>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <button type="button" className="au-link" onClick={() => void again()}>
          Send a new code
        </button>
        <button type="button" className="au-link" onClick={onChangeEmail}>
          Use a different email
        </button>
      </div>
      {resent && (
        <div className="au-toast" role="status">
          New code sent. Use the newest email; older codes stop working.
        </div>
      )}
    </form>
  );
}
