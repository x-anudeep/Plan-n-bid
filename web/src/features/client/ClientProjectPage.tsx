import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  closeProject,
  deleteDocument,
  deleteDraftProject,
  getProject,
  submitProject,
  updateDraftProject,
  uploadDocument,
  quoteKey,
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
  FileDrop,
  Loading,
  PageHeader,
  StatusTag,
  TYPE_LABELS,
  errorMessage,
  formatDate,
  formatMoney,
  useLoad,
} from '../../app/ui';
import { formFromProject, formProblems, formToInput, ProjectFields, type ProjectForm } from './ProjectFields';

/** Messages passed from the New project page via router state. */
export type ProjectFlash = { ok?: string; error?: string };

type VendorGroup = { vendor: ProfileRef | null; latest: Proposal; older: Proposal[] };

/** Latest version per vendor, newest activity first. */
export function groupByVendor(proposals: (Proposal & { vendor: ProfileRef | null })[]): VendorGroup[] {
  const by = new Map<string, (Proposal & { vendor: ProfileRef | null })[]>();
  for (const p of proposals) by.set(quoteKey(p), [...(by.get(quoteKey(p)) ?? []), p]);
  return [...by.values()]
    .map((list) => {
      const sorted = [...list].sort((a, b) => b.version_number - a.version_number);
      return { vendor: sorted[0]!.vendor, latest: sorted[0]!, older: sorted.slice(1) };
    })
    .sort((a, b) => (b.latest.sent_at ?? '').localeCompare(a.latest.sent_at ?? ''));
}

const vendorName = (v: ProfileRef | null) => v?.company_name || v?.full_name || 'Vendor';

function Timeline({ p }: { p: ProjectDetail }) {
  const sent = p.proposals.filter((x) => x.sent_at);
  const firstSent = sent.map((x) => x.sent_at!).sort()[0] ?? null;
  const accepted = p.proposals.find((x) => x.status === 'accepted');
  const steps = [
    { what: 'Project created', when: p.created_at, done: true },
    { what: 'Submitted to vendors', when: p.submitted_at, done: !!p.submitted_at },
    { what: sent.length ? `${groupByVendor(p.proposals).length} vendor(s) sent proposals` : 'First proposal', when: firstSent, done: !!firstSent },
    p.status === 'closed'
      ? { what: 'Closed', when: p.updated_at, done: true }
      : { what: accepted ? `Accepted ${vendorName(accepted.vendor)}` : 'You accept a proposal', when: accepted?.decided_at ?? null, done: !!accepted },
  ];
  return (
    <ol className="timeline" aria-label="Progress">
      {steps.map((s) => (
        <li key={s.what} className={s.done ? 'done' : ''}>
          <span className="mark">{s.done ? '✓' : '○'}</span>
          <span>{s.what}</span>
          <span className="when">{s.done ? formatDate(s.when) : ''}</span>
        </li>
      ))}
    </ol>
  );
}

function Proposals({ p }: { p: ProjectDetail }) {
  const groups = groupByVendor(p.proposals);
  if (!groups.length) {
    return <p className="muted">No proposals yet. Approved vendors were emailed when you submitted; you’ll get an email when one arrives.</p>;
  }
  return (
    <ul className="rows" aria-label="Proposals">
      {groups.map((g) => (
        <li key={g.latest.vendor_id}>
          <span className="grow">
            <span className="title">{vendorName(g.vendor)}</span>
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
          <StatusTag kind="proposal" status={g.latest.status} viewer="client" />
          <Link className={`btn${g.latest.status === 'sent' ? ' primary' : ''}`} to={`/client/proposals/${g.latest.id}`}>
            {g.latest.status === 'sent' ? 'Review' : 'View'}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Client's project: edit and submit while a draft; then status, proposals and files (handoff PortalStatus). */
export default function ClientProjectPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { can } = useSession();
  const { data: p, error: loadError, reload } = useLoad(() => getProject(id), [id]);
  const [flash, setFlash] = useState<ProjectFlash>(() => (location.state as ProjectFlash | null) ?? {});
  const [form, setForm] = useState<ProjectForm | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'close' | null>(null);
  const [uploadKind, setUploadKind] = useState<ProjectDocument['kind']>('required');

  if (!p) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the project…" />;

  const draft = p.status === 'draft';
  const open = p.status === 'submitted' || p.status === 'quoted';
  const f = form ?? formFromProject(p);
  const dirty = form !== null && JSON.stringify(form) !== JSON.stringify(formFromProject(p));
  const problems = formProblems(f);

  async function run(label: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(label);
    setFlash({});
    try {
      await fn();
      if (ok) setFlash({ ok });
      await reload();
    } catch (e) {
      setFlash({ error: errorMessage(e) });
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
    setFlash(failed.length ? { error: `These files didn't upload: ${failed.join('; ')}` } : { ok: `Uploaded ${files.length} file${files.length === 1 ? '' : 's'}.` });
    await reload();
  }

  const accepted = p.proposals.find((x) => x.status === 'accepted');
  const fileCount = p.project_documents.length;

  return (
    <div className="stack">
      <Link to="/client/projects" className="back-link">
        ← My projects
      </Link>
      <PageHeader
        title={p.title}
        kicker={
          <>
            {TYPE_LABELS[p.type]}
            {p.address ? ` · ${p.address}` : ''}
          </>
        }
        actions={<StatusTag kind="project" status={p.status} />}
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
            You accepted <b>{vendorName(accepted.vendor)}</b>’s proposal v{accepted.version_number} for <b>{formatMoney(accepted.amount, accepted.currency)}</b>. They’ve been notified.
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
          text="Close this project? Vendors who sent proposals are told, and nobody can send new ones."
          label="Close project"
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void run('Closing…', () => closeProject(p.id), 'Project closed.')}
        />
      )}

      <div className="two-col">
        <div className="stack">
          {draft ? (
            <>
              <section className="form-section">
                <h2>
                  <span className="step">01</span> Project
                </h2>
                <ProjectFields value={f} onChange={setForm} showErrors={tried} disabled={!!busy} />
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
              <section className="form-section">
                <h2>
                  <span className="step">02</span> Drawings <span className="count small muted">{fileCount}</span>
                </h2>
                <DocumentList
                  docs={p.project_documents}
                  busyId={busy ? 'all' : null}
                  onDelete={(d) => void run('Removing…', () => deleteDocument(d), `Removed ${d.name}.`)}
                  empty="No files yet. Add at least one plan file to submit."
                />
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
                  onClick={() => void run('Submitting…', () => submitProject(p.id), 'Submitted. Approved vendors have been emailed.')}
                >
                  Submit for proposals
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
            </>
          ) : (
            <>
              <section>
                <h2 className="section-title">
                  Proposals <span className="count">{groupByVendor(p.proposals).length}</span>
                </h2>
                <Proposals p={p} />
              </section>
              <section>
                <h2 className="section-title">
                  Your files <span className="count">{fileCount}</span>
                </h2>
                <DocumentList docs={p.project_documents} />
                {open && (
                  <div style={{ marginTop: 12 }}>
                    <FileDrop onFiles={(files) => void upload(files, 'optional')} disabled={!!busy} hint="Add an addendum or a missing sheet. Vendors see it right away." />
                  </div>
                )}
              </section>
            </>
          )}
        </div>
        <aside className="stack">
          <section className="card">
            <h2 className="disp" style={{ fontSize: 20, marginTop: 0 }}>
              Progress
            </h2>
            <Timeline p={p} />
          </section>
          {(p.description || typeof p.data?.needed_by === 'string') && !draft && (
            <section className="card summary">
              <dl>
                {typeof p.data?.needed_by === 'string' && p.data.needed_by && (
                  <>
                    <dt>Needed by</dt>
                    <dd>{formatDate(p.data.needed_by)}</dd>
                  </>
                )}
                {p.description && (
                  <>
                    <dt>Notes</dt>
                    <dd style={{ whiteSpace: 'pre-wrap' }}>{p.description}</dd>
                  </>
                )}
              </dl>
            </section>
          )}
          {open && (
            <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setConfirm('close')}>
              Close project
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
