import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { createProposal, getProject, listBidRequests, RESTRICTED_LABELS, type Proposal } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { DocumentList, ErrorBanner, Loading, PageHeader, StatusTag, TYPE_LABELS, errorMessage, formatDate, formatDue, formatMoney, useLoad } from '../../app/ui';
import { latestBids } from '../bids/bidMath';
import { defaultValidUntil, nextVersionInput } from './proposalMath';
import { RequestPanel } from './RequestPanel';
import { ProjectTabs } from './ProjectTabs';
import './vendor.css';

/** Vendor's view of a client project: plans, client, my proposal versions (handoff V2Review layout). */
export default function VendorProjectPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useSession();
  const { data, error: loadError, reload } = useLoad(async () => {
    const [project, bidRequests] = await Promise.all([getProject(id), listBidRequests(id)]);
    return { project, bidRequests };
  }, [id]);
  const p = data?.project;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data || !p) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the project…" />;
  const { bidRequests } = data;

  // RLS: a vendor only ever receives their own proposals here.
  const mine: Proposal[] = [...p.proposals].sort((a, b) => b.version_number - a.version_number);
  const latest = mine[0];
  const open = p.status === 'submitted' || p.status === 'quoted';
  const others = p.status === 'accepted' && latest?.status !== 'accepted';

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const created = await createProposal(
        latest ? nextVersionInput(latest) : { project_id: p!.id, currency: 'USD', data: { lines: [] }, valid_until: defaultValidUntil() },
      );
      navigate(`/vendor/proposals/${created.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  let cta: ReactNode = null;
  if (open && can('proposal.create')) {
    if (latest?.status === 'draft') {
      cta = (
        <Link className="btn primary" to={`/vendor/proposals/${latest.id}`}>
          Continue draft v{latest.version_number}
        </Link>
      );
    } else {
      const label = !latest ? 'Start a proposal' : latest.status === 'revision_requested' ? `Revise: start v${latest.version_number + 1}` : `New version (v${latest.version_number + 1})`;
      cta = (
        <button type="button" className="btn primary" disabled={busy} onClick={() => void start()}>
          {busy ? 'Starting…' : label}
        </button>
      );
    }
  }
  const clientName = p.client?.company_name || p.client?.full_name || 'Client';

  return (
    <div className="stack">
      <Link to="/vendor/projects" className="back-link">
        ← Projects
      </Link>
      <PageHeader
        title={p.title}
        kicker={
          <>
            {TYPE_LABELS[p.type]} · {clientName}
            {p.submitted_at ? ` · submitted ${formatDate(p.submitted_at)}` : ''}
          </>
        }
        actions={
          <>
            <StatusTag kind="project" status={p.status} />
            {open && can('estimate.manage') && !latest && (
              <Link className="btn" to={`/vendor/projects/${p.id}/takeoff`}>
                Start the takeoff
              </Link>
            )}
            {cta}
          </>
        }
      />
      <ProjectTabs projectId={p.id} quotationId={latest?.id} />
      {error && <ErrorBanner error={error} />}
      {latest?.status === 'revision_requested' && (
        <div className="banner banner--warn">
          <span>
            <b>{clientName} asked for a revision of v{latest.version_number}</b>
            {latest.decision_note ? `: “${latest.decision_note}”` : '.'}
          </span>
        </div>
      )}
      {others && <div className="banner banner--info">The client accepted another vendor’s proposal. This project is closed to new proposals.</div>}
      {!open && p.status === 'closed' && <div className="banner banner--info">The client closed this project.</div>}

      <div className="two-col">
        <div className="stack">
          <RequestPanel project={p} onChanged={reload} />
          <section>
            <h2 className="section-title">
              Plans <span className="count">{p.project_documents.length}</span>
            </h2>
            <DocumentList docs={p.project_documents} />
          </section>
          <section>
            <h2 className="section-title">
              My proposals <span className="count">{mine.length}</span>
            </h2>
            {mine.length ? (
              <ul className="rows" aria-label="My proposals">
                {mine.map((x) => (
                  <li key={x.id}>
                    <span className="grow">
                      <Link to={`/vendor/proposals/${x.id}`} className="title">
                        v{x.version_number}
                      </Link>
                      <span className="meta small muted">
                        {x.sent_at ? `sent ${formatDate(x.sent_at)}` : `draft, ${formatDate(x.created_at)}`}
                        {x.decision_note ? ` · client: “${x.decision_note}”` : ''}
                      </span>
                    </span>
                    <span className="num">{formatMoney(x.amount, x.currency)}</span>
                    <StatusTag kind="proposal" status={x.status} viewer="vendor" />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{open ? 'You haven’t sent a proposal yet.' : 'You didn’t send a proposal.'}</p>
            )}
          </section>
          <section>
            <h2 className="section-title">
              Bid requests <span className="count">{bidRequests.length}</span>
            </h2>
            {bidRequests.length > 0 && (
              <ul className="rows" aria-label="Bid requests">
                {bidRequests.map((r) => {
                  const best = latestBids(r.bids)[0];
                  return (
                    <li key={r.id}>
                      <span className="grow">
                        <Link to={`/vendor/bids/${r.id}`} className="title">
                          {r.title}
                        </Link>
                        <span className="meta small muted">
                          {r.items.length} item{r.items.length === 1 ? '' : 's'} · due {formatDue(r.due_date)} · {latestBids(r.bids).length}/{r.bid_request_suppliers.length} bids
                        </span>
                      </span>
                      <span className="num">{best ? formatMoney(best.amount, best.currency) : '—'}</span>
                      <StatusTag kind="bidRequest" status={r.status} />
                    </li>
                  );
                })}
              </ul>
            )}
            {can('bid_request.create') && p.status !== 'closed' && (
              <Link className="btn" to={`/vendor/bids/new?project=${p.id}`} style={{ marginTop: bidRequests.length ? 10 : 0 }}>
                Ask suppliers for prices
              </Link>
            )}
          </section>
        </div>
        <aside className="stack">
          <section className="card summary">
            <h2 className="small kicker" style={{ marginTop: 0 }}>
              Client
            </h2>
            <dl>
              <dt>Name</dt>
              <dd>{p.client?.full_name || '—'}</dd>
              {p.client?.company_name && (
                <>
                  <dt>Company</dt>
                  <dd>{p.client.company_name}</dd>
                </>
              )}
              {p.client?.email && (
                <>
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${p.client.email}`}>{p.client.email}</a>
                  </dd>
                </>
              )}
              {p.client?.phone && (
                <>
                  <dt>Phone</dt>
                  <dd>{p.client.phone}</dd>
                </>
              )}
            </dl>
          </section>
          <section className="card summary">
            <h2 className="small kicker" style={{ marginTop: 0 }}>
              Project
            </h2>
            <dl>
              <dt>Type</dt>
              <dd>{TYPE_LABELS[p.type]}</dd>
              <dt>Site</dt>
              <dd>{p.address || '—'}</dd>
              <dt>Needed by</dt>
              <dd>{p.due_date ? formatDate(p.due_date) : typeof p.data?.needed_by === 'string' ? formatDate(p.data.needed_by) : '—'}</dd>
              <dt>What to price</dt>
              <dd>{p.scope?.length ? p.scope.join(', ') : '—'}</dd>
              <dt>Restricted</dt>
              <dd>
                {RESTRICTED_LABELS[p.restricted ?? 'no']}
                {p.restricted && p.restricted !== 'no' ? ' · keep the files to your own staff' : ''}
              </dd>
              {p.description && (
                <>
                  <dt>Notes</dt>
                  <dd style={{ whiteSpace: 'pre-wrap' }}>{p.description}</dd>
                </>
              )}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
