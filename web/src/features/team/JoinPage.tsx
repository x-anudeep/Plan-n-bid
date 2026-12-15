import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { acceptOrgInvite, listMyOrgInvites, ORG_ROLE_LABELS } from '../../lib/api';
import { homePathFor } from '../../app/session/redirects';
import { useSession } from '../../app/session/useSession';
import { ErrorBanner, Loading, errorMessage, formatDate, useLoad } from '../../app/ui';

function SignedOut({ email }: { email: string | null }) {
  const q = email ? `&email=${encodeURIComponent(email)}` : '';
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <h1 className="disp" style={{ fontSize: 40, margin: 0 }}>
        You’re invited to a team.
      </h1>
      <p className="muted">
        Use the email the invite went to{email ? (
          <>
            {' '}
            (<b>{email}</b>)
          </>
        ) : null}
        . New here? Create your account and you’re on the team straight away, no approval needed.
      </p>
      <div className="row-actions">
        <Link className="btn primary" to={`/signup?role=vendor${q}`}>
          Create my account
        </Link>
        <Link className="btn" to={`/signin?next=${encodeURIComponent('/join')}${q}`}>
          I already have an account
        </Link>
      </div>
    </div>
  );
}

function Invites() {
  const { session, refresh } = useSession();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(() => listMyOrgInvites(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Looking for your invites…" />;

  const accept = async (id: string) => {
    setBusy(id);
    setActError(null);
    try {
      await acceptOrgInvite(id);
      const s = await refresh();
      navigate(s ? homePathFor(s) : '/', { replace: true });
    } catch (e) {
      setActError(errorMessage(e));
      setBusy(null);
    }
  };

  const org = session?.profile.org;
  return (
    <div className="stack" style={{ maxWidth: 620 }}>
      <h1 className="disp" style={{ fontSize: 40, margin: 0 }}>
        {data.length ? 'Join your team.' : 'No open invites.'}
      </h1>
      {actError && <ErrorBanner error={actError} />}
      {data.length ? (
        <ul className="rows">
          {data.map((i) => (
            <li key={i.id}>
              <div className="grow">
                <div className="title">{i.org_name}</div>
                <div className="meta">
                  As {ORG_ROLE_LABELS[i.org_role]}
                  {i.invited_by_name ? ` · invited by ${i.invited_by_name}` : ''} · expires {formatDate(i.expires_at)}
                </div>
              </div>
              <button type="button" className="btn primary" disabled={!!busy} onClick={() => void accept(i.id)}>
                {busy === i.id ? 'Joining…' : 'Join'}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          We couldn’t find an invite for <b>{session?.user.email}</b>. It may have expired or been sent to another address: ask your team admin
          to invite this email again.
        </p>
      )}
      {org && data.length > 0 && <p className="small muted">You’re on {org.name} now. Joining another team moves you there; your past work stays with {org.name}.</p>}
      {session && (
        <p>
          <Link to={homePathFor(session)}>Go to your home page</Link>
        </p>
      )}
    </div>
  );
}

/** Team invite links land here (prototype Team: “They get an email with a link”). */
export default function JoinPage() {
  const { status, session } = useSession();
  const [params] = useSearchParams();
  if (status === 'loading') return <p className="muted">Loading…</p>;
  return session ? <Invites /> : <SignedOut email={params.get('email')} />;
}
