import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  closeProject,
  deleteDocument,
  deleteDraftProject,
  getProject,
  postProjectMessage,
  submitProject,
  updateDraftProject,
  updateRequest,
  uploadDocument,
  quoteKey,
  RESTRICTED_LABELS,
  type OrgRef,
  type ProjectDetail,
  type ProjectDocument,
  type Proposal,
  type ProfileRef,
} from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import {
  ConfirmBar,
  DocumentList,
  ErrorBanner,
  Events,
  FileDrop,
  Loading,
  PageHeader,
  Pill,
  Sheet,
  Steps,
  TYPE_LABELS,
  errorMessage,
  formatDate,
  formatMoney,
  useLoad,
  Thread,
  Reply,
  type EventState,
} from '../../app/ui';
import { formFromProject, formProblems, formToInput, formToRequest, ProjectFields, type ProjectForm } from './ProjectFields';
import { customerStage, expectedBy } from './stage';
import './client.css';

/** Messages passed from the New request page via router state. */
export type ProjectFlash = { ok?: string; error?: string };

type WithRefs = Proposal & { vendor: ProfileRef | null; org?: OrgRef | null };
type VendorGroup = { vendor: ProfileRef | null; org: OrgRef | null; latest: WithRefs; older: WithRefs[] };

/** Latest version per company, newest activity first. */
export function groupByVendor(proposals: WithRefs[]): VendorGroup[] {
  const by = new Map<string, WithRefs[]>();
  for (const p of proposals) by.set(quoteKey(p), [...(by.get(quoteKey(p)) ?? []), p]);
  return [...by.values()]
    .map((list) => {
      const sorted = [...list].sort((a, b) => b.version_number - a.version_number);
      return { vendor: sorted[0]!.vendor, org: sorted[0]!.org ?? null, latest: sorted[0]!, older: sorted.slice(1) };
    })
    .sort((a, b) => (b.latest.sent_at ?? '').localeCompare(a.latest.sent_at ?? ''));
}

const vendorName = (v: ProfileRef | null, org?: OrgRef | null) => org?.name || v?.company_name || v?.full_name || 'Vendor';
const personName = (p: ProfileRef | null) => p?.full_name || p?.company_name || 'Someone';
const STEPS = ['Upload plan', 'Review & send', 'Receive quotation', 'Decide'];

function proposalPill(status: Proposal['status']) {
  if (status === 'sent') return <Pill tone="sel">Ready</Pill>;
  if (status === 'accepted') return <Pill tone="ok">Accepted</Pill>;
  if (status === 'revision_requested') return <Pill tone="attn">Revision asked</Pill>;
  return <Pill tone="n">{status.charAt(0).toUpperCase() + status.slice(1)}</Pill>;
}

function Proposals({ p }: { p: ProjectDetail }) {
  return (
    <ul className="rows" aria-label="Quotations">
      {groupByVendor(p.proposals).map((g) => (
        <li key={quoteKey(g.latest)}>
          <span className="grow">
            <span className="title">{vendorName(g.vendor, g.org)}</span>
            <span className="meta small muted">
              v{g.latest.version_number} · sent {formatDate(g.latest.sent_at)}
              {g.latest.valid_until ? ` · valid until ${formatDate(g.latest.valid_until)}` : ''}
              {g.older.length > 0 && (
                <>
                  {' '}
                  · earlier:{' '}
                  {g.older.map((o, i) => (
                    <span key={o.id}>
                      {i > 0 && ', '}
                      <Link to={`/client/proposals/${o.id}`}>v{o.version_number}</Link>
                    </span>
                  ))}
                </>
              )}
            </span>
          </span>
          <span className="num">{formatMoney(g.latest.amount, g.latest.currency)}</span>
          {proposalPill(g.latest.status)}
          <Link className={`btn${g.latest.status === 'sent' ? ' primary' : ''}`} to={`/client/proposals/${g.latest.id}`}>
            {g.latest.status === 'sent' ? 'Review and decide' : 'View'}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const HEADLINE: Record<string, string> = {
  waiting: 'Waiting for vendors to review your request.',
  declined: 'The vendors who looked couldn’t take this on yet.',
  pricing: 'Your quotation is on its way.',
  ready: 'Your quotation is ready.',
  accepted: 'You accepted a quotation.',
  closed: 'You withdrew this request.',
};

/** Customer's request: edit and send while a draft; then waiting → being priced → decide (handoff RequestWaiting / QuotationProgress). */
export default function ClientProjectPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { can, profile } = useSession();
  const { data: p, error: loadError, reload } = useLoad(() => getProject(id), [id]);
  const [flash, setFlash] = useState<ProjectFlash>(() => (location.state as ProjectFlash | null) ?? {});
  const [form, setForm] = useState<ProjectForm | null>(null);
  const [editing, setEditing] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'close' | null>(null);
  const [uploadKind, setUploadKind] = useState<ProjectDocument['kind']>('required');

  if (!p) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the request…" />;

  const me = profile?.id ?? '';
  const draft = p.status === 'draft';
  const open = p.status === 'submitted' || p.status === 'quoted';
  const f = form ?? formFromProject(p);
  const dirty = form !== null && JSON.stringify(form) !== JSON.stringify(formFromProject(p));
  const problems = formProblems(f);
  const stage = customerStage(p);
  const responses = p.project_vendors ?? [];
  const messages = p.project_messages ?? [];
  const accepted = p.proposals.find((x) => x.status === 'accepted');
  const fileCount = p.project_documents.length;

  async function run(label: string, fn: () => Promise<unknown>, ok?: string): Promise<boolean> {
    setBusy(label);
    setFlash({});
    try {
      await fn();
      if (ok) setFlash({ ok });
      await reload();
      return true;
    } catch (e) {
      setFlash({ error: errorMessage(e) });
      return false;
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function upload(files: File[], kind: ProjectDocument['kind']) {
    const failed: string[] = [];
    for (const [i, file] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}: ${file.name}…`);
      try {
        await uploadDocument(p!.id, file, kind);
      } catch (e) {
        failed.push(`${file.name} (${errorMessage(e)})`);
      }
    }
    setBusy(null);
    setFlash(
      failed.length
        ? { error: `These files didn't upload: ${failed.join('; ')}` }
        : { ok: `Added ${files.length === 1 ? files[0]!.name : `${files.length} files`}.${draft ? '' : ' Vendors see it on the request.'}` },
    );
    await reload();
  }

  function stopEditing() {
    setEditing(false);
    setForm(null);
    setTried(false);
  }

  // Company threads: every company that took the request on, sent a quotation or wrote.
  const orgs = new Map<string, string>();
  for (const r of responses) if (r.status === 'accepted') orgs.set(r.org_id, r.org?.name ?? 'Vendor');
  for (const x of p.proposals) if (x.org_id) orgs.set(x.org_id, vendorName(x.vendor, x.org));
  for (const m of messages) if (m.org_id && !orgs.has(m.org_id)) orgs.set(m.org_id, 'Vendor');
  const notes = messages.filter((m) => m.org_id === null);
  const firstSent = p.proposals.map((x) => x.sent_at).filter((x): x is string => !!x).sort()[0] ?? null;
  const firstAccept = responses.filter((r) => r.status === 'accepted').sort((a, b) => a.decided_at.localeCompare(b.decided_at))[0];
  const due = expectedBy(p);
  const step = stage.key === 'ready' ? 3 : stage.key === 'accepted' || stage.key === 'closed' ? 4 : 2;
  const events: { what: string; when?: string; state: EventState }[] = [
    { what: 'Request sent', when: formatDate(p.submitted_at), state: 'done' },
    firstAccept
      ? {
          what: `${firstAccept.org?.name ?? 'A vendor'} took it on${firstAccept.estimator ? `, ${personName(firstAccept.estimator)} estimating` : ''}`,
          when: formatDate(firstAccept.decided_at),
          state: 'done',
        }
      : { what: 'A vendor takes it on', when: 'Usually within a business day', state: 'now' },
    firstSent
      ? { what: 'Quotation sent', when: formatDate(firstSent), state: 'done' }
      : { what: 'Quotation sent', when: due ? `Expected by ${formatDate(due)}` : undefined, state: firstAccept ? 'now' : 'todo' },
    accepted
      ? { what: 'You accepted', when: formatDate(accepted.decided_at), state: 'done' }
      : { what: 'Your decision', when: 'Accept, request a revision, or decline', state: stage.key === 'ready' ? 'now' : 'todo' },
  ];

  return (
    <div className="stack portal">
      <Link to="/client/projects" className="back-link">
        ← My quotations
      </Link>
      {!draft && <Steps names={STEPS} current={step} />}
      <PageHeader
        title={p.title}
        kicker={
          <span className="mono">
            {TYPE_LABELS[p.type]}
            {p.address ? ` · ${p.address}` : ''}
          </span>
        }
        sub={draft ? 'Not sent yet. Finish the details, add your plans, then send it.' : HEADLINE[stage.key]}
        actions={<Pill tone={stage.tone}>{stage.label}</Pill>}
      />
      {flash.ok && (
        <div className="banner banner--ok" role="status">
          {flash.ok}
        </div>
      )}
      {flash.error && <ErrorBanner error={flash.error} />}
      {accepted && (
        <div className="banner banner--ok">
          <span>
            You accepted <b>{vendorName(accepted.vendor, accepted.org)}</b>’s quotation v{accepted.version_number} for{' '}
            <b>{formatMoney(accepted.amount, accepted.currency)}</b>
            {accepted.client_reference ? ` (your reference ${accepted.client_reference})` : ''}. They’ve been notified.
          </span>
          <Link className="btn" to={`/client/proposals/${accepted.id}`}>
            View
          </Link>
        </div>
      )}
      {confirm === 'delete' && (
        <ConfirmBar
          text="Delete this draft and its files? This can’t be undone."
          label="Delete draft"
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() =>
            void (async () => {
              setBusy('Deleting…');
              try {
                await deleteDraftProject(p.id);
                navigate('/client/projects', { replace: true });
              } catch (e) {
                setFlash({ error: errorMessage(e) });
                setBusy(null);
                setConfirm(null);
              }
            })()
          }
        />
      )}
      {confirm === 'close' && (
        <ConfirmBar
          text="Withdraw this request? Vendors stop working on it and are told. Open quotations are withdrawn."
          label="Withdraw"
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void run('Withdrawing…', () => closeProject(p.id), 'Request withdrawn.')}
        />
      )}

      {draft ? (
        <div className="split">
          <div className="main">
            <section>
              <Sheet>Project</Sheet>
              <div style={{ marginTop: 14 }}>
                <ProjectFields value={f} onChange={setForm} showErrors={tried} disabled={!!busy} />
              </div>
              <div className="form-actions" style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={!dirty || !!busy}
                  onClick={() => {
                    setTried(true);
                    if (problems.title || problems.type) return;
                    void run('Saving…', () => updateDraftProject(p.id, formToInput(f, p.data)).then(() => setForm(null)), 'Saved.');
                  }}
                >
                  Save changes
                </button>
              </div>
            </section>
            <section>
              <Sheet right={fileCount}>Drawings</Sheet>
              <div style={{ marginTop: 12 }}>
                <DocumentList
                  docs={p.project_documents}
                  busyId={busy ? 'all' : null}
                  onDelete={(d) => void run('Removing…', () => deleteDocument(d), `Removed ${d.name}.`)}
                  empty="No files yet. Add at least one plan file to send."
                />
              </div>
              <div className="row-actions" style={{ margin: '12px 0 8px' }}>
                <label className="small muted">
                  Upload as{' '}
                  <select className="select" value={uploadKind} onChange={(e) => setUploadKind(e.target.value as ProjectDocument['kind'])}>
                    <option value="required">Main plans</option>
                    <option value="optional">Supporting file</option>
                  </select>
                </label>
              </div>
              <FileDrop onFiles={(files) => void upload(files, uploadKind)} disabled={!!busy} />
            </section>
            <div className="form-actions">
              <button
                type="button"
                className="btn primary"
                disabled={!!busy || dirty || !fileCount || !can('project.submit')}
                title={dirty ? 'Save your changes first.' : !fileCount ? 'Add at least one plan file.' : undefined}
                onClick={() => void run('Sending…', () => submitProject(p.id), 'Sent. We’ll email you when a vendor takes it on.')}
              >
                Send for quotation
              </button>
              <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setConfirm('delete')}>
                Delete draft
              </button>
              {busy && (
                <span className="muted small" role="status">
                  {busy}
                </span>
              )}
            </div>
          </div>
          <aside>
            <section>
              <Sheet>What happens next</Sheet>
              <p className="small muted">Once you send it, vendors review your plans. One takes it on and names your estimator, who prepares your quotation.</p>
            </section>
          </aside>
        </div>
      ) : (
        <div className="split">
          <div className="main">
            {p.proposals.length > 0 && (
              <section>
                <Sheet right={groupByVendor(p.proposals).length}>Quotations</Sheet>
                <Proposals p={p} />
              </section>
            )}

            {[...orgs.entries()].map(([orgId, name]) => {
              const thread = messages.filter((m) => m.org_id === orgId);
              const resp = responses.find((r) => r.org_id === orgId);
              const waitingOnYou = thread.length > 0 && !thread[thread.length - 1]!.from_client;
              return (
                <section key={orgId} aria-label={`Questions from ${name}`}>
                  <Sheet right={waitingOnYou ? <Pill tone="rev">Waiting on you</Pill> : null}>Questions from {name}</Sheet>
                  {!thread.length && (
                    <p className="small muted">
                      No questions so far{resp?.estimator ? `. ${personName(resp.estimator)} is your estimator` : ''}. Ask anything here.
                    </p>
                  )}
                  <Thread messages={thread} me={me} />
                  {p.status !== 'closed' && (
                    <Reply
                      label={waitingOnYou ? 'Your answer' : `Write to ${name}`}
                      placeholder="Type your message"
                      button={waitingOnYou ? 'Send answer' : 'Send'}
                      disabled={!!busy}
                      onSend={(text) => run('Sending…', () => postProjectMessage(p.id, text, orgId), `Sent to ${name}.`)}
                    />
                  )}
                </section>
              );
            })}

            {responses.length > 0 && (
              <section>
                <Sheet>Vendors</Sheet>
                <ul className="responses" aria-label="Vendor responses">
                  {responses.map((r) => (
                    <li key={r.org_id}>
                      <span className="grow">
                        <b>{r.org?.name ?? 'Vendor'}</b>
                        <span className="small muted" style={{ display: 'block' }}>
                          {r.status === 'accepted'
                            ? `Pricing it${r.estimator ? ` · ${personName(r.estimator)} is your estimator` : ''}${r.expected_by ? ` · expected by ${formatDate(r.expected_by)}` : ''}`
                            : `Can’t take this on: “${r.reason}”`}
                        </span>
                      </span>
                      <Pill tone={r.status === 'accepted' ? 'ok' : 'n'}>{r.status === 'accepted' ? 'Accepted' : 'Declined'}</Pill>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-label="Request details">
              <Sheet
                right={
                  open && !editing ? (
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={!!busy}
                      onClick={() => {
                        setEditing(true);
                        setForm(formFromProject(p));
                      }}
                    >
                      Edit details
                    </button>
                  ) : null
                }
              >
                Your request
              </Sheet>
              {editing ? (
                <div className="stack" style={{ marginTop: 14 }}>
                  <ProjectFields value={f} onChange={setForm} showErrors={tried} disabled={!!busy} typeLocked />
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={!!busy || !dirty}
                      onClick={() => {
                        setTried(true);
                        if (problems.title) return;
                        void run('Saving…', () => updateRequest(p.id, formToRequest(f)), 'Saved. Vendors working on it see what changed.').then((ok) => ok && stopEditing());
                      }}
                    >
                      Save changes
                    </button>
                    <button type="button" className="btn ghost" onClick={stopEditing}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <dl className="kvlist" style={{ marginTop: 8 }}>
                  <div className="kv">
                    <dt>Quotation needed by</dt>
                    <dd>{p.due_date ? formatDate(p.due_date) : 'No date'}</dd>
                  </div>
                  <div className="kv">
                    <dt>What to price</dt>
                    <dd>{p.scope?.length ? p.scope.join(', ') : TYPE_LABELS[p.type]}</dd>
                  </div>
                  <div className="kv">
                    <dt>Government or restricted</dt>
                    <dd>{RESTRICTED_LABELS[p.restricted ?? 'no']}</dd>
                  </div>
                  <div className="kv">
                    <dt>Job site</dt>
                    <dd>{p.address || '—'}</dd>
                  </div>
                  {p.description && (
                    <div className="kv">
                      <dt>Notes</dt>
                      <dd style={{ whiteSpace: 'pre-wrap' }}>{p.description}</dd>
                    </div>
                  )}
                </dl>
              )}
            </section>

            <section>
              <Sheet right={fileCount}>Your files</Sheet>
              <div style={{ marginTop: 12 }}>
                <DocumentList docs={p.project_documents} />
              </div>
              {open && (
                <div style={{ marginTop: 12 }}>
                  <FileDrop onFiles={(files) => void upload(files, 'optional')} disabled={!!busy} hint="Add an addendum or a missing sheet. Vendors see it right away." />
                </div>
              )}
            </section>
          </div>

          <aside>
            <section>
              <Sheet right="✓ done · ○ expected">Progress</Sheet>
              <Events items={events} />
            </section>
            {(open || notes.length > 0) && (
              <section aria-label="Notes to vendors">
                <Sheet>Notes to every vendor</Sheet>
                <Thread messages={notes} me={me} />
                {open && (
                  <Reply
                    label="Need it sooner? Anything changed?"
                    placeholder="e.g. Bid date moved up to Dec 9."
                    button="Send a note"
                    disabled={!!busy}
                    onSend={(text) => run('Sending…', () => postProjectMessage(p.id, text), 'Note sent. Vendors working on it got an email.')}
                  />
                )}
              </section>
            )}
            {open && (
              <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setConfirm('close')}>
                Withdraw request
              </button>
            )}
            {p.status === 'closed' && can('project.submit') && (
              <Link className="btn" to="/client/projects/new">
                Request a quote for another project
              </Link>
            )}
            {busy && (
              <span className="muted small" role="status">
                {busy}
              </span>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
