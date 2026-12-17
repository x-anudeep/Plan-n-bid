import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { acceptCustomerInvite, getCustomerInviteInfo } from '../../lib/api';
import { homePathFor } from '../../app/session/redirects';
import { useSession } from '../../app/session/useSession';
import { ErrorBanner, Loading, errorMessage, useLoad } from '../../app/ui';

/** A vendor's invite link (email "customer_invite"): create a customer account, or accept with the one you have. */
export default function CustomerInvitePage() {
  const { id = '' } = useParams();
  const { status, session, refresh } = useSession();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(async () => ({ info: await getCustomerInviteInfo(id) }), [id]);
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);
  if (status === 'loading' || !data) return <Loading error={error} onRetry={() => void reload()} what="Opening your invite…" />;
  const i = data.info;

  if (!i) {
    return (
      <div className="stack" style={{ maxWidth: 560 }}>
        <h1 className="disp" style={{ fontSize: 40, margin: 0 }}>
          This invite link doesn’t work.
        </h1>
        <p className="muted">Check that you opened the whole link from the email, or ask your vendor to send a new invite.</p>
      </div>
    );
  }

  const q = `&email=${encodeURIComponent(i.email)}`;
  const here = `/customer-invite/${id}`;
  const accept = async () => {
    setBusy(true);
    setActError(null);
    try {
      await acceptCustomerInvite(id);
      const s = await refresh();
      navigate(s?.profile.status === 'approved' ? '/client/projects/new' : s ? homePathFor(s) : '/', { replace: true });
    } catch (e) {
      setActError(errorMessage(e));
      setBusy(false);
    }
  };

  const mine = session && session.user.email?.toLowerCase() === i.email.toLowerCase();
  return (
    <div className="stack" style={{ maxWidth: 600 }}>
      <div className="kicker">Invitation{i.org_city ? ` · ${i.org_city}` : ''}</div>
      <h1 className="disp" style={{ fontSize: 40, margin: 0 }}>
        {i.org_name} would like to quote your project.
      </h1>
      <p className="muted">
        {i.from_name} invited {i.name ? <b>{i.name}</b> : 'you'} ({i.email}) to send plans for a quotation. You upload the plans, {i.org_name} prices the
        work and sends you the quotation here.
      </p>
      {i.message && (
        <blockquote className="note" style={{ margin: 0 }}>
          “{i.message}”
        </blockquote>
      )}
      {actError && <ErrorBanner error={actError} />}

      {i.state !== 'open' ? (
        <p className="banner banner--info">
          {i.state === 'accepted' ? (
            <span>
              This invite was already accepted. <Link to={session ? homePathFor(session) : `/signin?next=${encodeURIComponent('/client/projects')}${q}`}>Sign in to your requests</Link>.
            </span>
          ) : (
            <span>This invite {i.state === 'expired' ? 'has expired' : 'was withdrawn'}. Ask {i.org_name} to send a new one.</span>
          )}
        </p>
      ) : !session ? (
        <div className="row-actions">
          <Link className="btn primary" to={`/signup?invite=${encodeURIComponent(id)}${q}`}>
            Create my account
          </Link>
          <Link className="btn" to={`/signin?next=${encodeURIComponent(here)}${q}`}>
            I already have an account
          </Link>
        </div>
      ) : !mine ? (
        <p className="banner banner--warn">
          <span>
            This invite is for <b>{i.email}</b>, but you’re signed in as <b>{session.user.email}</b>. Sign out, then open the link again.
          </span>
        </p>
      ) : session.profile.role !== 'client' ? (
        <p className="banner banner--warn">
          <span>
            This email has a {session.profile.role} account. Customers need their own account: ask {i.org_name} to invite a different address.
          </span>
        </p>
      ) : (
        <div className="row-actions">
          <button type="button" className="btn primary" disabled={busy} onClick={() => void accept()}>
            {busy ? 'Accepting…' : `Accept and send ${i.org_name} my plans`}
          </button>
        </div>
      )}
    </div>
  );
}
