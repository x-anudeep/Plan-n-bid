import { useState } from 'react';
import { Link } from 'react-router-dom';
import { updatePassword } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { homePathFor } from '../../app/session/redirects';
import { FullPageStatus } from '../../app/session/guards';
import { PasswordForm } from './PasswordForm';
import './auth.css';

/** Supabase puts link errors (expired, already used) in the URL hash or query. */
function linkError(): string | null {
  const read = (s: string) => new URLSearchParams(s.replace(/^[#?]/, '')).get('error_description');
  return read(window.location.hash) ?? read(window.location.search);
}

/**
 * /reset-password: the "Forgot password?" email link lands here. Supabase signs the user in from the
 * link (detectSessionInUrl), then they choose a new password.
 */
export default function ResetPasswordPage() {
  const { status, session } = useSession();
  const [error] = useState(linkError);
  const [saved, setSaved] = useState(false);

  if (!error && status === 'loading') return <FullPageStatus>Checking your link…</FullPageStatus>;

  if (error || !session) {
    return (
      <div className="au">
        <h1 className="disp">Link expired</h1>
        <p className="lede">This password reset link has expired or was already used. Each link works once, for one hour.</p>
        <Link className="au-btn primary" to="/signin?method=password" style={{ textAlign: 'center', textDecoration: 'none' }}>
          Ask for a new link
        </Link>
        <p className="small muted">
          Or <Link to="/signin">sign in with an email code</Link> instead.
        </p>
      </div>
    );
  }

  if (saved) {
    return (
      <div className="au">
        <h1 className="disp">Password saved</h1>
        <div className="au-toast" role="status">
          You&apos;re signed in. Next time, use the Password tab on the sign-in page (email codes still work too).
        </div>
        <Link className="au-btn primary" to={homePathFor(session)} style={{ textAlign: 'center', textDecoration: 'none' }}>
          Continue
        </Link>
      </div>
    );
  }

  return (
    <div className="au">
      <div>
        <div className="kicker">Plan-n-Bid</div>
        <h1 className="disp">Choose a new password</h1>
        <p className="lede" style={{ marginTop: 10 }}>
          For <b>{session.user.email}</b>.
        </p>
      </div>
      <PasswordForm
        submitLabel="Save password"
        onSave={async (pw) => {
          await updatePassword(pw);
          setSaved(true);
        }}
      />
    </div>
  );
}
