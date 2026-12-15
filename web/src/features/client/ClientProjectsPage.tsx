import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listProjects, quoteKey, type ProjectListItem } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { Loading, PageHeader, Pill, Stats, TYPE_LABELS, formatDate, formatMoney, useLoad } from '../../app/ui';
import { customerStage, expectedBy } from './stage';
import './client.css';

type Tab = 'all' | 'open' | 'draft' | 'accepted' | 'closed';
const TABS: [Tab, string][] = [
  ['all', 'All'],
  ['open', 'Open'],
  ['draft', 'Not sent'],
  ['accepted', 'Accepted'],
  ['closed', 'Withdrawn'],
];
const inTab = (p: ProjectListItem, t: Tab) =>
  t === 'all' || (t === 'open' ? p.status === 'submitted' || p.status === 'quoted' : p.status === t);

/** One line under the status: what happened last, or what's expected. */
function subline(p: ProjectListItem): string {
  const s = customerStage(p);
  const sent = p.proposals.filter((x) => x.status === 'sent');
  const acc = p.proposals.find((x) => x.status === 'accepted');
  switch (s.key) {
    case 'draft':
      return 'Finish and send it';
    case 'ready':
      return sent.length === 1
        ? `v${sent[0]!.version_number} sent ${formatDate(sent[0]!.sent_at)}`
        : `${new Set(sent.map(quoteKey)).size} quotations to compare`;
    case 'pricing': {
      const by = expectedBy(p);
      return by ? `Expected by ${formatDate(by)}` : 'An estimator is on it';
    }
    case 'accepted':
      return acc ? `You accepted v${acc.version_number} on ${formatDate(acc.decided_at)}` : 'Accepted';
    case 'declined':
      return 'Vendors who looked couldn’t take it on';
    case 'closed':
      return 'You withdrew this request';
    default:
      return p.due_date ? `Needed by ${formatDate(p.due_date)}` : 'Vendors have been told';
  }
}

/** Customer home: every request and where it stands (handoff MyQuotations). */
export default function ClientProjectsPage() {
  const { can } = useSession();
  const { data, error, reload } = useLoad(() => listProjects(), []);
  const [tab, setTab] = useState<Tab>('all');

  const newBtn = can('project.submit') ? (
    <Link className="btn primary" to="/client/projects/new">
      New request
    </Link>
  ) : null;

  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Loading your quotations…" />;
  const shown = data.filter((p) => inTab(p, tab));
  const count = (k: string) => data.filter((p) => customerStage(p).key === k).length;

  return (
    <div className="stack portal">
      <PageHeader
        title="Your quotations."
        kicker="Customer"
        sub="Every request you’ve sent. Open a quotation to accept it, ask for a revision, or decline."
        actions={newBtn}
      />
      <Stats
        items={[
          [count('ready'), 'Ready for your decision'],
          [count('pricing'), 'Being priced'],
          [count('waiting') + count('declined'), 'Waiting for review'],
          [count('accepted'), 'Accepted'],
        ]}
      />
      <div className="tabs" role="group" aria-label="Filter">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {label}
            <span className="n">{data.filter((p) => inTab(p, k)).length}</span>
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="data" aria-label="Requests">
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Sent</th>
              <th scope="col">Status</th>
              <th scope="col" className="right">
                Quotation
              </th>
              <th scope="col">
                <span className="vh">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const s = customerStage(p);
              const acc = p.proposals.find((x) => x.status === 'accepted');
              const ready = p.proposals.filter((x) => x.status === 'sent');
              const value = acc ?? (ready.length === 1 ? ready[0] : undefined);
              const files = p.project_documents.length;
              return (
                <tr key={p.id}>
                  <td>
                    <Link to={`/client/projects/${p.id}`}>
                      <b>{p.title}</b>
                    </Link>
                    <span className="small muted" style={{ display: 'block' }}>
                      {TYPE_LABELS[p.type]}
                      {p.scope?.length ? ` · ${p.scope.join(', ')}` : ''} · {files} file{files === 1 ? '' : 's'}
                    </span>
                  </td>
                  <td className="small muted">{formatDate(p.submitted_at)}</td>
                  <td>
                    <Pill tone={s.tone}>{s.label}</Pill>
                    <span className="small muted" style={{ display: 'block', marginTop: 4 }}>
                      {subline(p)}
                    </span>
                  </td>
                  <td className="right num">{value ? formatMoney(value.amount, value.currency) : ready.length > 1 ? `${ready.length} to compare` : '—'}</td>
                  <td className="right">
                    <Link className={`btn${s.primary ? ' primary' : ''}`} to={`/client/projects/${p.id}`}>
                      {s.cta}
                    </Link>
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={5} className="empty">
                  {data.length ? 'Nothing here.' : 'No requests yet. Send your plans to get a quotation.'}
                  {!data.length && newBtn && <div style={{ marginTop: 12 }}>{newBtn}</div>}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="small muted">Prices are what vendors quoted you. Questions? Reply to your estimator on the request.</p>
    </div>
  );
}
