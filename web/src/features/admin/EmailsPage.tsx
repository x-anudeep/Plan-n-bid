import { useCallback, useEffect, useState } from 'react';
import { listEmailOutbox, retryFailedEmails, sendQueuedEmails, toApiError, type EmailOutboxRow } from '../../lib/api';
import './admin.css';

type Status = EmailOutboxRow['status'];
type Tab = Status | 'all';
const TABS: [Tab, string][] = [
  ['failed', 'Failed'],
  ['pending', 'Queued'],
  ['sending', 'Sending'],
  ['sent', 'Sent'],
  ['all', 'All'],
];

export const TEMPLATE_LABELS: Record<string, string> = {
  user_awaiting_approval: 'New user to approve',
  account_approved: 'Account approved',
  account_suspended: 'Account suspended',
  project_submitted: 'Project submitted',
  proposal_received: 'Proposal received',
  proposal_accepted: 'Proposal accepted',
  proposal_rejected: 'Proposal declined',
  revision_requested: 'Revision requested',
  proposal_withdrawn: 'Proposal withdrawn',
  project_closed: 'Project closed',
  extraction_done: 'Plan read',
  bid_request_invited: 'Bid request invite',
  bid_received: 'Bid received',
  bid_awarded: 'Bid selected',
  bid_rejected: 'Bid not selected',
  bid_request_closed: 'Bid request closed',
  team_invite: 'Team invite',
  team_invite_accepted: 'Joined the team',
  request_accepted: 'Request taken on',
  request_declined: 'Request declined',
  estimator_assigned: 'Estimator assigned',
  project_message: 'Project message',
  request_updated: 'Request changed',
};

function when(iso: string) {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function Pill({ s }: { s: Status }) {
  if (s === 'sent')
    return (
      <span className="tm-pill ok">
        <i aria-hidden="true">✓</i>Sent
      </span>
    );
  if (s === 'failed') return <span className="tm-pill bad">Failed</span>;
  return <span className="tm-pill inv">{s === 'pending' ? 'Queued' : 'Sending'}</span>;
}

/** /admin/emails — the email outbox: what went out, what failed and why, and a retry. */
export default function EmailsPage() {
  const [rows, setRows] = useState<EmailOutboxRow[] | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await listEmailOutbox());
    } catch (e) {
      setError(toApiError(e).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function retry() {
    setBusy(true);
    setError(null);
    setToast(null);
    try {
      const n = await retryFailedEmails();
      const r = await sendQueuedEmails();
      setToast(`${n} email${n === 1 ? '' : 's'} put back in the queue · ${r.sent} of ${r.claimed} sent now.`);
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (!rows) {
    return (
      <div className="tm">
        {error ? (
          <div className="tm-error" role="alert">
            {error}{' '}
            <button type="button" className="tm-link" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : (
          <p className="muted" role="status">
            Loading emails…
          </p>
        )}
      </div>
    );
  }

  const count = (t: Tab) => (t === 'all' ? rows.length : rows.filter((r) => r.status === t).length);
  const failed = count('failed');
  const shown = tab === 'all' ? rows : rows.filter((r) => r.status === tab);
  const sandbox = rows.some((r) => r.status === 'failed' && /resend 403/.test(r.last_error ?? ''));

  return (
    <div className="tm">
      <div className="tm-head">
        <div>
          <div className="kicker">Admin · email outbox</div>
          <h1 className="disp">Emails</h1>
          <p className="muted">
            The latest {rows.length} emails Plan-n-Bid queued. Failed ones are retried automatically up to 5 times; “Retry failed” starts them over now.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="tm-btn" disabled={busy} onClick={() => void load()}>
            Refresh
          </button>
          <button type="button" className="tm-btn primary" disabled={busy || failed === 0} onClick={() => void retry()}>
            {busy ? 'Retrying…' : `Retry failed (${failed})`}
          </button>
        </div>
      </div>

      {toast && (
        <div className="tm-toast" role="status">
          {toast}
        </div>
      )}
      {error && (
        <div className="tm-error" role="alert">
          {error}
        </div>
      )}
      {sandbox && (
        <p className="small muted">
          “resend 403” usually means Resend is still in test mode: it delivers only to the account owner’s address until you verify a sending domain.
        </p>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Filter by status">
        {TABS.map(([k, n]) => (
          <button key={k} type="button" className="tm-seg" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {n}
            <span className="c">{count(k)}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="muted">No emails here.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="tm-tt" aria-label="Emails">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Recipient</th>
                <th scope="col">Email</th>
                <th scope="col">Status</th>
                <th scope="col">Attempts</th>
                <th scope="col">Last error</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {when(r.created_at)}
                    {r.sent_at && <span className="small muted" style={{ display: 'block' }}>sent {when(r.sent_at)}</span>}
                  </td>
                  <td>{r.to_email}</td>
                  <td>
                    {TEMPLATE_LABELS[r.template] ?? r.template}
                    <span className="small muted" style={{ display: 'block' }}>
                      {r.template}
                    </span>
                  </td>
                  <td>
                    <Pill s={r.status} />
                  </td>
                  <td>{r.attempts}</td>
                  <td className="small" style={{ maxWidth: 360, wordBreak: 'break-word' }}>
                    {r.last_error ?? <span className="muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
