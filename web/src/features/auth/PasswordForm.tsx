import { useState, type FormEvent } from 'react';
import { PASSWORD_MIN, passwordProblem } from '../../lib/api';
import { errorText } from './ui';
import './auth.css';

/** New password + confirm, checked here (12+ characters, matching) and again by Supabase Auth. */
export function PasswordForm({ submitLabel, onSave }: { submitLabel: string; onSave: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(password);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form className="au" onSubmit={submit} noValidate aria-label="Set password">
      <label className="au-field">
        New password
        <input
          className="au-input"
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(null);
          }}
          autoComplete="new-password"
          aria-describedby="pw-hint"
          autoFocus
        />
        <span id="pw-hint" className="au-hint">
          At least {PASSWORD_MIN} characters. A short sentence works well.
        </span>
      </label>
      <label className="au-field">
        Repeat new password
        <input
          className="au-input"
          type="password"
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setError(null);
          }}
          autoComplete="new-password"
        />
      </label>
      {error && (
        <div className="au-err" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="au-btn primary" disabled={busy}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </form>
  );
}
