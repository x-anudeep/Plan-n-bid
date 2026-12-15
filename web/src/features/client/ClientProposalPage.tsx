import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { decideProposal, getProposal, listProposals, quoteKey } from '../../lib/api';
import { ErrorBanner, Loading, ProposalView, StatusTag, WhyVendor, errorMessage, formatMoney, useLoad } from '../../app/ui';
import './client.css';

type Mode = 'accept' | 'revision' | 'decline' | null;

/** One quotation version + the vendor's company page; accept (with a PO / reference), ask for a revision, or decline (handoff Decide). */
export default function ClientProposalPage() {
  const { id = '' } = useParams();
  const { data, error: loadError, reload } = useLoad(async () => {
    const proposal = await getProposal(id);
    const versions = (await listProposals(proposal.project_id)).filter((x) => quoteKey(x) === quoteKey(proposal));
    return { proposal, versions };
  }, [id]);
  const [mode, setMode] = useState<Mode>(null);
  const [agree, setAgree] = useState(false);
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!data) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the quotation…" />;
  const { proposal: p, versions } = data;
  const project = p.project;
  const projectOpen = project?.status === 'submitted' || project?.status === 'quoted';
  const canDecide = p.status === 'sent' && projectOpen;
  const vendor = p.org?.name || p.vendor?.company_name || p.vendor?.full_name || 'the vendor';
  const vendorRef = p.org && p.vendor ? { ...p.vendor, company_name: p.org.name } : p.vendor;
  const newer = versions.find((v) => v.version_number > p.version_number && v.status !== 'draft');

  async function decide(decision: 'accepted' | 'rejected' | 'revision_requested') {
    setBusy(true);
    setError(null);
    try {
      if (decision === 'accepted') await decideProposal(p.id, decision, undefined, reference);
      else await decideProposal(p.id, decision, note);
      setDone(
        decision === 'accepted'
          ? `Accepted. ${vendor} has been notified and will confirm the job and schedule.${reference.trim() ? ` Your reference: ${reference.trim()}.` : ''}`
          : decision === 'revision_requested'
            ? `Revision requested. ${vendor} will send a new version.`
            : `Declined. ${vendor} has been notified.`,
      );
      setMode(null);
      setNote('');
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Link to={`/client/projects/${p.project_id}`} className="back-link">
        ← {project?.title ?? 'Project'}
      </Link>
      {done && (
        <div className="banner banner--ok" role="status">
          {done}
        </div>
      )}
      {error && <ErrorBanner error={error} />}
      {newer && (
        <div className="banner banner--info">
          <span>
            {vendor} sent a newer version (v{newer.version_number}).
          </span>
          <Link className="btn" to={`/client/proposals/${newer.id}`}>
            Open v{newer.version_number}
          </Link>
        </div>
      )}
      <div className="two-col">
        <div className="decide-doc">
          <ProposalView proposal={p} vendor={vendorRef} project={project} viewer="client" />
          {p.org && (
            <section className="qdoc" aria-label={`Why ${p.org.name}`}>
              <div className="pgbrk" style={{ marginTop: -32 }}>
                <span>Page 2 · Why {p.org.name.replace(/\.$/, '')}</span>
                <span>v{p.version_number}</span>
              </div>
              <WhyVendor org={p.org} />
              <p className="small muted" style={{ marginBottom: 0 }}>
                This page describes {p.org.name.replace(/\.$/, '')}. It does not change the scope, price or terms of the quotation.
              </p>
            </section>
          )}
        </div>
        <aside className="stack">
          {canDecide ? (
            <section className="decision" aria-label="Your decision">
              <h2 className="disp" style={{ fontSize: 20, margin: 0 }}>
                Your decision
              </h2>
              {mode === null && (
                <>
                  <button type="button" className="btn primary" onClick={() => setMode('accept')}>
                    Accept quotation
                  </button>
                  <button type="button" className="btn" onClick={() => setMode('revision')}>
                    Request a revision
                  </button>
                  <button type="button" className="btn ghost" onClick={() => setMode('decline')}>
                    Decline
                  </button>
                </>
              )}
              {mode === 'accept' && (
                <>
                  <label className="field">
                    <span>Your PO or subcontract number (optional)</span>
                    <input className="input" value={reference} maxLength={100} placeholder="e.g. APX-4471" onChange={(e) => setReference(e.target.value)} />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                    <span>
                      I accept quotation v{p.version_number} from {vendor} for <b>{formatMoney(p.amount, p.currency)}</b>, with its assumptions, exclusions and terms.
                    </span>
                  </label>
                  <p className="small muted" style={{ margin: 0 }}>
                    Other vendors’ open quotations on this project are declined automatically.
                  </p>
                  <div className="row-actions">
                    <button type="button" className="btn primary" disabled={!agree || busy} onClick={() => void decide('accepted')}>
                      {busy ? 'Accepting…' : 'Accept quotation'}
                    </button>
                    <button type="button" className="btn ghost" onClick={() => setMode(null)}>
                      Back
                    </button>
                  </div>
                </>
              )}
              {(mode === 'revision' || mode === 'decline') && (
                <>
                  <label className="field">
                    <span>{mode === 'revision' ? 'What should change?' : 'Why are you declining? (optional)'}</span>
                    <textarea
                      className="input"
                      value={note}
                      maxLength={2000}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={mode === 'revision' ? 'e.g. Price the railings in black powder coat.' : 'The vendor sees this.'}
                    />
                  </label>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busy || (mode === 'revision' && note.trim().length < 3)}
                      onClick={() => void decide(mode === 'revision' ? 'revision_requested' : 'rejected')}
                    >
                      {busy ? 'Sending…' : mode === 'revision' ? 'Request revision' : 'Decline quotation'}
                    </button>
                    <button type="button" className="btn ghost" onClick={() => setMode(null)}>
                      Back
                    </button>
                  </div>
                </>
              )}
            </section>
          ) : (
            <section className="card">
              <p style={{ marginTop: 0 }}>
                <StatusTag kind="proposal" status={p.status} viewer="client" />
              </p>
              <p className="muted small" style={{ marginBottom: 0 }}>
                {p.status === 'sent' && !projectOpen
                  ? `This project is ${project?.status}, so proposals can’t be decided any more.`
                  : p.status === 'revision_requested'
                    ? `You asked ${vendor} for a new version. It will show up here.`
                    : p.status === 'superseded'
                      ? 'A newer version replaced this one.'
                      : p.status === 'withdrawn'
                        ? `${vendor} withdrew this proposal.`
                        : p.status === 'accepted' && p.client_reference
                          ? `You accepted it. Your reference: ${p.client_reference}.`
                          : 'This quotation is decided.'}
              </p>
            </section>
          )}
          {versions.length > 1 && (
            <section className="card">
              <h2 className="small kicker" style={{ marginTop: 0 }}>
                All versions from {vendor}
              </h2>
              <ul className="docs">
                {versions
                  .filter((v) => v.status !== 'draft')
                  .sort((a, b) => b.version_number - a.version_number)
                  .map((v) => (
                    <li key={v.id}>
                      <span className="grow">
                        {v.id === p.id ? <b>v{v.version_number} (this one)</b> : <Link to={`/client/proposals/${v.id}`}>v{v.version_number}</Link>}{' '}
                        <span className="num">{formatMoney(v.amount, v.currency)}</span>
                      </span>
                      <StatusTag kind="proposal" status={v.status} viewer="client" />
                    </li>
                  ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
