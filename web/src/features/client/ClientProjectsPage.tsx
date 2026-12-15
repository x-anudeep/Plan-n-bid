import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listProjects, quoteKey, type ProjectListItem } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { Kpi, Loading, PageHeader, StatusTag, TYPE_LABELS, formatDate, formatMoney, useLoad } from '../../app/ui';

type Tab = 'all' | 'draft' | 'open' | 'accepted' | 'closed';
const TABS: [Tab, string][] = [
  ['all', 'All'],
  ['open', 'Open'],
  ['draft', 'Drafts'],
  ['accepted', 'Accepted'],
  ['closed', 'Closed'],
];
const inTab = (p: ProjectListItem, t: Tab) =>
  t === 'all' || (t === 'open' ? p.status === 'submitted' || p.status === 'quoted' : p.status === t);
const waiting = (p: ProjectListItem) => p.proposals.filter((x) => x.status === 'sent').length;

/** What the client should do next on a row. */
function action(p: ProjectListItem): { label: string; primary: boolean } {
  if (p.status === 'draft') return { label: 'Continue', primary: true };
  if (waiting(p)) return { label: `Review ${waiting(p)} proposal${waiting(p) === 1 ? '' : 's'}`, primary: true };
  return { label: 'View', primary: false };
}

/** Client home: every project and where it stands (handoff CustQuotes). */
export default function ClientProjectsPage() {
  const { can } = useSession();
  const { data, error, reload } = useLoad(() => listProjects(), []);
  const [tab, setTab] = useState<Tab>('all');

  const newBtn = can('project.submit') ? (
    <Link className="btn primary" to="/client/projects/new">
      New project
    </Link>
  ) : null;

  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Loading your projects…" />;
  const shown = data.filter((p) => inTab(p, tab));
  const accepted = (p: ProjectListItem) => p.proposals.find((x) => x.status === 'accepted');

  return (
    <div className="stack">
      <PageHeader
        title="Your projects."
        kicker="Client"
        sub="Every project you’ve sent. Open one to review proposals: accept, ask for a revision, or decline."
        actions={newBtn}
      />
      <div className="kpis">
        <Kpi label="Ready for your decision" value={data.filter((p) => waiting(p) > 0).length} tone="orange" />
        <Kpi label="Waiting for proposals" value={data.filter((p) => p.status === 'submitted').length} />
        <Kpi label="Drafts" value={data.filter((p) => p.status === 'draft').length} />
        <Kpi label="Accepted" value={data.filter((p) => p.status === 'accepted').length} tone="green" />
      </div>
      <div className="tabs" role="group" aria-label="Filter">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {label}
            <span className="n">{data.filter((p) => inTab(p, k)).length}</span>
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="data" aria-label="Projects">
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Status</th>
              <th scope="col">Submitted</th>
              <th scope="col" className="right">
                Proposals
              </th>
              <th scope="col">
                <span className="vh">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const a = action(p);
              const acc = accepted(p);
              return (
                <tr key={p.id}>
                  <td>
                    <Link to={`/client/projects/${p.id}`}>
                      <b>{p.title}</b>
                    </Link>
                    <span className="small muted" style={{ display: 'block' }}>
                      {TYPE_LABELS[p.type]}
                      {p.address ? ` · ${p.address}` : ''} · {p.project_documents.length} file{p.project_documents.length === 1 ? '' : 's'}
                    </span>
                  </td>
                  <td>
                    <StatusTag kind="project" status={p.status} />
                  </td>
                  <td className="small muted">{formatDate(p.submitted_at)}</td>
                  <td className="right num">{acc ? formatMoney(acc.amount, acc.currency) : new Set(p.proposals.map(quoteKey)).size || '—'}</td>
                  <td className="right">
                    <Link className={`btn${a.primary ? ' primary' : ''}`} to={`/client/projects/${p.id}`}>
                      {a.label}
                    </Link>
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={5} className="empty">
                  {data.length ? 'Nothing here.' : 'No projects yet. Start one and upload your plans.'}
                  {!data.length && newBtn && <div style={{ marginTop: 12 }}>{newBtn}</div>}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="small muted">The proposals column shows how many vendors replied, or the accepted price.</p>
    </div>
  );
}
