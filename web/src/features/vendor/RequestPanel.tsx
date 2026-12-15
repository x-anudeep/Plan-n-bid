import { useState } from 'react';
import { listTeam, postProjectMessage, respondToRequest, type ProjectDetail } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { ErrorBanner, Pill, Reply, Sheet, Thread, errorMessage, formatDate, useLoad } from '../../app/ui';

type Mode = null | 'accept' | 'decline';

/**
 * The customer's request as a vendor company sees it: take it on (name the estimator, say when) or decline with a reason,
 * then questions and answers with the customer. Minimal "scope call" until Phase 11's full screen.
 */
export function RequestPanel({ project: p, onChanged }: { project: ProjectDetail; onChanged: () => Promise<unknown> }) {
  const { can, profile } = useSession();
  const me = profile?.id ?? '';
  const canAssign = can('project.assign');
  const open = p.status === 'submitted' || p.status === 'quoted';
  // RLS: a vendor only receives their own company's response and thread (plus the customer's notes to everyone).
  const mine = p.project_vendors?.[0] ?? null;
  const messages = p.project_messages ?? [];
  const team = useLoad(() => (canAssign && open ? listTeam() : Promise.resolve([])), [canAssign, open]);
  const [mode, setMode] = useState<Mode>(null);
  const [estimator, setEstimator] = useState('');
  const [expected, setExpected] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const clientName = p.client?.company_name || p.client?.full_name || 'the customer';
  const active = (team.data ?? []).filter((m) => m.status === 'approved');

  async function run(fn: () => Promise<unknown>, done: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await fn();
      setOk(done);
      setMode(null);
      await onChanged();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Customer request" className="stack" style={{ gap: 12 }}>
      <Sheet
        right={
          mine ? (
            <Pill tone={mine.status === 'accepted' ? 'ok' : 'n'}>{mine.status === 'accepted' ? 'Taken on' : 'Declined'}</Pill>
          ) : open ? (
            <Pill tone="attn">Needs a decision</Pill>
          ) : null
        }
      >
        Request from {clientName}
      </Sheet>
      {error && <ErrorBanner error={error} />}
      {ok && (
        <div className="banner banner--ok" role="status">
          {ok}
        </div>
      )}
      {mine?.status === 'accepted' && (
        <p className="small" style={{ margin: 0 }}>
          {mine.estimator_id === me ? 'You are' : `${mine.estimator?.full_name || 'A teammate'} is`} the estimator
          {mine.expected_by ? `; quotation expected by ${formatDate(mine.expected_by)}` : ''}. {clientName} was told.
        </p>
      )}
      {mine?.status === 'declined' && (
        <p className="small" style={{ margin: 0 }}>
          Your company declined: “{mine.reason}”.
        </p>
      )}
      {!mine && open && !canAssign && <p className="small muted" style={{ margin: 0 }}>Waiting for someone on your team to take it on or decline it.</p>}

      {open && canAssign && mode === null && (
        <div className="row-actions">
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => {
              setEstimator(mine?.estimator_id ?? me);
              setExpected(mine?.expected_by ?? '');
              setMode('accept');
            }}
          >
            {mine?.status === 'accepted' ? 'Change estimator or date' : 'Take it on'}
          </button>
          {mine?.status !== 'declined' && (
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setMode('decline')}>
              Decline
            </button>
          )}
        </div>
      )}
      {mode === 'accept' && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="fields">
            <label className="field">
              <span>Estimator</span>
              <select className="select" value={estimator} onChange={(e) => setEstimator(e.target.value)}>
                {!active.some((m) => m.id === me) && <option value={me}>Me</option>}
                {active.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id === me ? `Me (${m.full_name || m.email})` : m.full_name || m.email}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Quotation expected by (optional)</span>
              <input className="input" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
            </label>
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void run(
                  () => respondToRequest(p.id, { accept: true, estimatorId: estimator || undefined, expectedBy: expected || null }),
                  `Taken on. ${clientName} was emailed${estimator && estimator !== me ? ', and so was the estimator' : ''}.`,
                )
              }
            >
              {busy ? 'Saving…' : 'Take it on'}
            </button>
            <button type="button" className="btn ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {mode === 'decline' && (
        <div className="stack" style={{ gap: 10 }}>
          <label className="field">
            <span>Why can’t you take it on? {clientName} sees this.</span>
            <textarea className="input" value={reason} maxLength={1000} placeholder="e.g. The job site is outside our service area." onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="row-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy || !reason.trim()}
              onClick={() => void run(() => respondToRequest(p.id, { accept: false, reason }), `Declined. ${clientName} was told why.`)}
            >
              {busy ? 'Saving…' : 'Decline request'}
            </button>
            <button type="button" className="btn ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {(messages.length > 0 || (open && mine?.status !== 'declined')) && (
        <div>
          <Sheet>Messages with {clientName}</Sheet>
          {!messages.length && <p className="small muted">No messages yet. Ask the customer about anything unclear on the plans.</p>}
          <Thread messages={messages} me={me} />
          {open && mine?.status !== 'declined' && (
            <Reply
              label={`Ask ${clientName}`}
              placeholder="e.g. Is the mezzanine guard in our scope, or by others?"
              button="Send"
              disabled={busy}
              onSend={(text) => run(() => postProjectMessage(p.id, text), `Sent. ${clientName} got an email.`)}
            />
          )}
        </div>
      )}
    </section>
  );
}
