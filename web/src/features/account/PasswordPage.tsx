import { useState } from 'react';
import { updatePassword } from '../../lib/api';
import { PageHeader } from '../../app/ui';
import { useSession } from '../../app/session/useSession';
import { PasswordForm } from '../auth/PasswordForm';

/** /account/password: set a first password, or change it. Email codes keep working either way. */
export default function PasswordPage() {
  const { user } = useSession();
  const [saved, setSaved] = useState(0);

  return (
    <div style={{ maxWidth: 480 }}>
      <PageHeader
        kicker="Your account"
        title="Set / change password"
        sub={
          <>
            Optional: with a password you can sign in without waiting for a code. Signed in as <b>{user?.email}</b>.
          </>
        }
      />
      {saved > 0 && (
        <div className="au-toast" role="status" style={{ marginBottom: 16 }}>
          Password saved. Use the Password tab next time you sign in.
        </div>
      )}
      {/* key: a fresh, empty form after each save */}
      <PasswordForm
        key={saved}
        submitLabel="Save password"
        onSave={async (pw) => {
          await updatePassword(pw);
          setSaved((n) => n + 1);
        }}
      />
    </div>
  );
}
