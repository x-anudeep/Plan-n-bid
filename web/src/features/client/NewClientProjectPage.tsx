import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { acceptCustomerInvite, createProject, listMyCustomerInvites, listMyVendors, submitProject, uploadDocument, RESTRICTED_LABELS, type Project, type ProjectDocument } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { Bar, ErrorBanner, FileDrop, Loading, PageHeader, Pill, Sheet, Steps, TYPE_LABELS, errorMessage, formatBytes, formatDate, useLoad } from '../../app/ui';
import { emptyForm, formProblems, formToInput, ProjectBasics, RequestDetails, type ProjectForm } from './ProjectFields';
import type { ProjectFlash } from './ClientProjectPage';
import './client.css';

type Pending = { file: File; kind: ProjectDocument['kind'] };
const STEPS = ['Upload plan', 'Review & send'];

/** New request in two steps (handoff UploadPlan → ReviewAndSend), then "Your request has been sent." */
export default function NewClientProjectPage() {
  const { profile } = useSession();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<ProjectForm>(emptyForm);
  const [files, setFiles] = useState<Pending[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ project: Project; failed: string[] } | null>(null);
  // Requests go to a vendor who invited this customer.
  const { data: vendorData, error: vendorError, reload: reloadVendors } = useLoad(async () => {
    const [vendors, invites] = await Promise.all([listMyVendors(), listMyCustomerInvites()]);
    return { vendors, invites };
  }, []);
  const [vendorId, setVendorId] = useState('');
  const vendors = vendorData?.vendors ?? [];
  const toOrg = vendors.find((v) => v.org_id === vendorId) ?? vendors[0];
  const toName = toOrg?.org?.name ?? 'your vendor';
  const navigate = useNavigate();
  const problems = formProblems(form);
  const valid = !problems.title && !problems.type;
  const bytes = files.reduce((n, f) => n + f.file.size, 0);

  function add(list: File[]) {
    setFiles((cur) => {
      const hasMain = cur.some((f) => f.kind === 'required');
      // The first file is the main plan set unless one is already marked.
      return [...cur, ...list.map((file, i) => ({ file, kind: (!hasMain && i === 0 ? 'required' : 'optional') as Pending['kind'] }))];
    });
  }

  function next() {
    setTried(true);
    if (!valid) return;
    if (!files.length) {
      setError('Add your plans first. Full drawing sets are fine.');
      return;
    }
    setError(null);
    setStep(1);
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }

  async function save(submit: boolean) {
    setTried(true);
    if (!valid || busy) return;
    setError(null);
    setBusy('Creating the request…');
    let projectId: string | null = null;
    try {
      const p = await createProject({ ...formToInput(form), org_id: toOrg?.org_id ?? null });
      projectId = p.id;
      const failed: string[] = [];
      for (const [i, f] of files.entries()) {
        setBusy(`Uploading ${i + 1} of ${files.length}: ${f.file.name}…`);
        try {
          await uploadDocument(p.id, f.file, f.kind);
        } catch (e) {
          failed.push(`${f.file.name} (${errorMessage(e)})`);
        }
      }
      if (!submit || failed.length === files.length) {
        const flash: ProjectFlash = failed.length
          ? { error: `These files didn't upload: ${failed.join('; ')}. Add them again below, then send.` }
          : { ok: 'Saved for later. Send it when you’re ready.' };
        navigate(`/client/projects/${p.id}`, { state: flash });
        return;
      }
      setBusy('Sending…');
      const done = await submitProject(p.id);
      setSent({ project: done, failed });
      setBusy(null);
      if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    } catch (e) {
      setBusy(null);
      if (projectId) navigate(`/client/projects/${projectId}`, { state: { error: `Saved, but not sent: ${errorMessage(e)}` } satisfies ProjectFlash });
      else setError(errorMessage(e));
    }
  }

  if (sent) {
    const p = sent.project;
    return (
      <div className="stack portal">
        <Steps names={STEPS} current={2} />
        <section aria-label="Request sent" className="stack" style={{ maxWidth: 720, gap: 18 }}>
          <span style={{ alignSelf: 'flex-start' }}>
            <Pill tone="ok">Request sent</Pill>
          </span>
          <h1 className="disp" style={{ fontSize: 48, margin: 0 }}>
            Your request has been sent.
          </h1>
          <p style={{ margin: 0, fontSize: 17 }}>Sent to {toName}. We’ll email you when they take it on and name your estimator, and again when your quotation is ready.</p>
          {sent.failed.length > 0 && <ErrorBanner error={`These files didn't upload: ${sent.failed.join('; ')}. Add them on the request page.`} />}
          <dl className="kvlist">
            <div className="kv">
              <dt>Project</dt>
              <dd>{p.title}</dd>
            </div>
            <div className="kv">
              <dt>Drawings</dt>
              <dd>
                {files.length - sent.failed.length} file{files.length - sent.failed.length === 1 ? '' : 's'}
              </dd>
            </div>
            {p.due_date && (
              <div className="kv">
                <dt>Quotation needed by</dt>
                <dd>{formatDate(p.due_date)}</dd>
              </div>
            )}
            <div className="kv">
              <dt>Notifications go to</dt>
              <dd>{profile?.email}</dd>
            </div>
          </dl>
          <div className="row-actions">
            <Link className="btn primary" to="/client/projects">
              Go to My quotations
            </Link>
            <Link className="btn" to={`/client/projects/${p.id}`}>
              Open the request
            </Link>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setSent(null);
                setForm(emptyForm);
                setFiles([]);
                setTried(false);
                setStep(0);
              }}
            >
              Send another request
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (!vendorData) return <Loading error={vendorError} onRetry={() => void reloadVendors()} what="Loading…" />;
  if (!vendors.length) return <NoVendor invites={vendorData.invites} onAccepted={() => void reloadVendors()} />;

  return (
    <div className="stack portal">
      <Link to="/client/projects" className="back-link">
        ← My quotations
      </Link>
      <Steps names={STEPS} current={step} />
      {step === 0 ? (
        <PageHeader title="Send us your plans." kicker="New request" sub="Full drawing sets are fine. Vendors find the sheets they need." />
      ) : (
        <PageHeader
          title="Check what vendors should price."
          kicker={
            <span className="mono">
              {form.title.trim()} · {files.length} file{files.length === 1 ? '' : 's'} · {formatBytes(bytes)}
            </span>
          }
          sub="Pick everything you want quoted. An estimator checks your plans and asks if something is unclear."
        />
      )}
      {error && <ErrorBanner error={error} />}
      <div className="split">
        <div className="main stack" style={{ gap: 24 }}>
          {step === 0 ? (
            <>
              <section>
                <Sheet right="PDF, images or specs">Drawings</Sheet>
                <div style={{ marginTop: 14 }}>
                  <FileDrop onFiles={add} disabled={!!busy} hint="Plans, specs and addenda. No need to pick out pages." />
                </div>
                {files.length > 0 && (
                  <ul className="docs" style={{ marginTop: 12 }} aria-label="Files to upload">
                    {files.map((f, i) => (
                      <li key={`${f.file.name}-${i}`}>
                        <span className="grow">
                          <span className="name">{f.file.name}</span>
                          <span className="small muted" style={{ display: 'block' }}>
                            {formatBytes(f.file.size)}
                          </span>
                        </span>
                        <label className="check small">
                          <input
                            type="checkbox"
                            checked={f.kind === 'required'}
                            disabled={!!busy}
                            onChange={(e) => setFiles((cur) => cur.map((x, j) => (j === i ? { ...x, kind: e.target.checked ? 'required' : 'optional' } : x)))}
                          />
                          Main plans
                        </label>
                        <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} aria-label={`Remove ${f.file.name}`}>
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section>
                <Sheet>Project</Sheet>
                <div style={{ marginTop: 14 }}>
                  <ProjectBasics value={form} onChange={setForm} showErrors={tried} disabled={!!busy} />
                </div>
              </section>
            </>
          ) : (
            <section>
              <Sheet right={form.type ? TYPE_LABELS[form.type] : null}>What to price</Sheet>
              <div style={{ marginTop: 14 }}>
                <RequestDetails value={form} onChange={setForm} disabled={!!busy} />
              </div>
            </section>
          )}
        </div>
        <aside>
          {step === 0 ? (
            <>
              <Sheet>What happens next</Sheet>
              <ol className="small" style={{ margin: '12px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <li>You tell {toName} what to price, then send.</li>
                <li>{toName} takes it on and names your estimator.</li>
                <li>The estimator prepares your quotation. You can answer questions here.</li>
                <li>You accept, ask for a revision, or decline.</li>
              </ol>
            </>
          ) : (
            <>
              <Sheet>Your request</Sheet>
              <dl className="kvlist" style={{ marginTop: 8 }}>
                <div className="kv">
                  <dt>Sending to</dt>
                  <dd>
                    {vendors.length > 1 ? (
                      <select className="select" aria-label="Sending to" value={toOrg?.org_id ?? ''} disabled={!!busy} onChange={(e) => setVendorId(e.target.value)}>
                        {vendors.map((v) => (
                          <option key={v.org_id} value={v.org_id}>
                            {v.org?.name ?? 'Vendor'}
                          </option>
                        ))}
                      </select>
                    ) : (
                      toName
                    )}
                  </dd>
                </div>
                <div className="kv">
                  <dt>Needed by</dt>
                  <dd>{form.due_date ? formatDate(form.due_date) : 'No date'}</dd>
                </div>
                <div className="kv">
                  <dt>Job site</dt>
                  <dd>{form.address.trim() || '—'}</dd>
                </div>
                <div className="kv">
                  <dt>Restricted</dt>
                  <dd>{RESTRICTED_LABELS[form.restricted]}</dd>
                </div>
                <div className="kv">
                  <dt>Files</dt>
                  <dd>{files.length}</dd>
                </div>
              </dl>
              <p className="small muted">You can still add files, change the date or send a note after sending.</p>
            </>
          )}
        </aside>
      </div>
      <Bar text={busy ?? (step === 0 ? `${files.length} file${files.length === 1 ? '' : 's'} ready${files.length ? ` · ${formatBytes(bytes)}` : ''}` : 'You won’t be charged. This asks for a quotation only.')}>
        {step === 0 ? (
          <>
            <button type="button" className="btn ghost" disabled={!!busy} onClick={() => void save(false)}>
              Save for later
            </button>
            <button type="button" className="btn primary" disabled={!!busy} onClick={next}>
              Continue
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setStep(0)}>
              Back
            </button>
            <button type="button" className="btn" disabled={!!busy} onClick={() => void save(false)}>
              Save for later
            </button>
            <button type="button" className="btn primary" disabled={!!busy} onClick={() => void save(true)}>
              Send for quotation
            </button>
          </>
        )}
      </Bar>
    </div>
  );
}

/** No vendor has invited this customer yet: requests need one. Open invites to their email can be accepted here. */
function NoVendor({ invites, onAccepted }: { invites: { id: string; org_name: string; from_name: string; message: string | null }[]; onAccepted: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="stack portal" style={{ maxWidth: 640 }}>
      <Link to="/client/projects" className="back-link">
        ← My quotations
      </Link>
      <PageHeader title={invites.length ? 'Accept your invite to send plans.' : 'You need an invite from your vendor.'} kicker="New request" />
      {error && <ErrorBanner error={error} />}
      {invites.length ? (
        <ul className="rows" aria-label="Invites">
          {invites.map((i) => (
            <li key={i.id}>
              <span className="grow">
                <span className="title">{i.org_name}</span>
                <span className="meta small muted">
                  {i.from_name ? `invited by ${i.from_name}` : 'invited you'}
                  {i.message ? ` · “${i.message}”` : ''}
                </span>
              </span>
              <button
                type="button"
                className="btn primary"
                disabled={!!busy}
                onClick={() => {
                  setBusy(i.id);
                  setError(null);
                  acceptCustomerInvite(i.id).then(onAccepted, (e) => {
                    setError(errorMessage(e));
                    setBusy(null);
                  });
                }}
              >
                {busy === i.id ? 'Accepting…' : 'Accept'}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          Requests go to a vendor who invited you. Ask your vendor to invite this email address; the email has a link that connects your account.
        </p>
      )}
    </div>
  );
}
