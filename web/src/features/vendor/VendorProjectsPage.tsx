import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { listProjects, PROJECT_TYPES, type ProjectListItem, type ProjectType } from '../../lib/api';
import { Kpi, Loading, PageHeader, StatusTag, TYPE_LABELS, formatDate, formatMoney, useDebounced, useLoad } from '../../app/ui';
import './vendor.css';

type Tab = 'all' | 'new' | 'progress' | 'won' | 'closed';
const TABS: [Tab, string][] = [
  ['new', 'Needs a proposal'],
  ['progress', 'In progress'],
  ['won', 'Won'],
  ['closed', 'Closed or lost'],
  ['all', 'All'],
];

/** RLS returns only this vendor's proposals, so `p.proposals` is "mine". */
export const myLatest = (p: ProjectListItem) => [...p.proposals].sort((a, b) => b.version_number - a.version_number)[0];
const open = (p: ProjectListItem) => p.status === 'submitted' || p.status === 'quoted';

function tabOf(p: ProjectListItem): Exclude<Tab, 'all'> {
  const mine = myLatest(p);
  if (mine?.status === 'accepted') return 'won';
  if (!open(p)) return 'closed';
  if (!mine || mine.status === 'withdrawn') return 'new';
  return 'progress';
}

function action(p: ProjectListItem): { label: string; primary: boolean } {
  const mine = myLatest(p);
  if (!open(p)) return { label: 'View', primary: false };
  if (!mine || mine.status === 'withdrawn') return { label: 'Start proposal', primary: true };
  if (mine.status === 'draft') return { label: `Continue v${mine.version_number}`, primary: true };
  if (mine.status === 'revision_requested') return { label: 'Revise', primary: true };
  return { label: 'View', primary: false };
}

/** Vendor home: submitted projects from every client (handoff Projects + Home KPIs). */
export default function VendorProjectsPage() {
  const { data, error, reload } = useLoad(() => listProjects(), []);
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? 'new';
  const type = params.get('type') as ProjectType | null;
  const [q, setQ] = useState(params.get('q') ?? '');
  const query = useDebounced(q.trim().toLowerCase());
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const filtered = useMemo(
    () =>
      (data ?? []).filter(
        (p) =>
          (!type || p.type === type) &&
          (!query || [p.title, p.address, p.client?.company_name, p.client?.full_name].some((s) => s?.toLowerCase().includes(query))),
      ),
    [data, type, query],
  );

  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Loading projects…" />;
  const count = (t: Tab) => filtered.filter((p) => t === 'all' || tabOf(p) === t).length;
  const shown = filtered.filter((p) => tab === 'all' || tabOf(p) === tab);
  const latestStatus = (s: string) => data.filter((p) => myLatest(p)?.status === s && open(p)).length;

  return (
    <div className="stack">
      <PageHeader title="Projects" kicker="Vendor" sub="Every project clients have submitted. Send a proposal; each revision is a new version." />
      <div className="kpis">
        <Kpi label="Need a proposal" value={data.filter((p) => tabOf(p) === 'new').length} tone="orange" />
        <Kpi label="Revision requested" value={latestStatus('revision_requested')} tone="orange" />
        <Kpi label="Waiting on the client" value={latestStatus('sent')} />
        <Kpi label="Won" value={data.filter((p) => tabOf(p) === 'won').length} tone="green" />
      </div>
      <div className="toolbar">
        <input className="input search" type="search" value={q} onChange={(e) => { setQ(e.target.value); setParam('q', e.target.value || null); }} placeholder="Search project, client or address" aria-label="Search" />
        <div className="chips" role="group" aria-label="Type">
          {PROJECT_TYPES.map((t) => (
            <button key={t} type="button" className="chip" aria-pressed={type === t} onClick={() => setParam('type', type === t ? null : t)}>
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="tabs" role="group" aria-label="Filter">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setParam('tab', k)}>
            {label}
            <span className="n">{count(k)}</span>
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="data" aria-label="Projects">
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Client</th>
              <th scope="col">Status</th>
              <th scope="col">Submitted</th>
              <th scope="col">My proposal</th>
              <th scope="col">
                <span className="vh">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const mine = myLatest(p);
              const a = action(p);
              return (
                <tr key={p.id}>
                  <td>
                    <Link to={`/vendor/projects/${p.id}`}>
                      <b>{p.title}</b>
                    </Link>
                    <span className="small muted" style={{ display: 'block' }}>
                      {TYPE_LABELS[p.type]}
                      {p.address ? ` · ${p.address}` : ''} · {p.project_documents.length} file{p.project_documents.length === 1 ? '' : 's'}
                    </span>
                  </td>
                  <td className="small">{p.client?.company_name || p.client?.full_name || '—'}</td>
                  <td>
                    <StatusTag kind="project" status={p.status} />
                  </td>
                  <td className="small muted">{formatDate(p.submitted_at)}</td>
                  <td>
                    {mine ? (
                      <span className="small">
                        v{mine.version_number} · <StatusTag kind="proposal" status={mine.status} viewer="vendor" />{' '}
                        <span className="num">{formatMoney(mine.amount, mine.currency)}</span>
                      </span>
                    ) : (
                      <span className="small muted">—</span>
                    )}
                  </td>
                  <td className="right">
                    <Link className={`btn${a.primary ? ' primary' : ''}`} to={`/vendor/projects/${p.id}`}>
                      {a.label}
                    </Link>
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={6} className="empty">
                  {data.length ? 'Nothing here.' : 'No submitted projects yet. You’ll get an email when a client submits one.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
