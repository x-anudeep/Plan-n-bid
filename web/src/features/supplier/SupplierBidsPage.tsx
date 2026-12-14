import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listBidRequests, supplierProjects, type BidRequestWithRefs } from '../../lib/api';
import { Kpi, Loading, PageHeader, StatusTag, TYPE_LABELS, formatDue, formatMoney, useLoad } from '../../app/ui';
import { latestBids } from '../bids/bidMath';

type Tab = 'todo' | 'sent' | 'won' | 'closed';
const TABS: [Tab, string][] = [
  ['todo', 'To bid'],
  ['sent', 'Bid sent'],
  ['won', 'Won'],
  ['closed', 'Closed'],
];

/** RLS: a supplier receives only their own bids, so the latest one is "mine". */
export const myBid = (r: BidRequestWithRefs) => latestBids(r.bids)[0];

function tabOf(r: BidRequestWithRefs): Tab {
  const mine = myBid(r);
  if (mine?.status === 'accepted') return 'won';
  if (r.status !== 'open') return 'closed';
  return mine ? 'sent' : 'todo';
}

/** Supplier home: bid requests from vendors (handoff PARfq, supplier side). */
export default function SupplierBidsPage() {
  const { data, error, reload } = useLoad(async () => {
    const [requests, projects] = await Promise.all([listBidRequests(), supplierProjects()]);
    return { requests, projects: new Map(projects.map((p) => [p.id, p])) };
  }, []);
  const [tab, setTab] = useState<Tab>('todo');
  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Loading bid requests…" />;
  const { requests, projects } = data;
  const shown = requests.filter((r) => tabOf(r) === tab);
  const count = (t: Tab) => requests.filter((r) => tabOf(r) === t).length;

  return (
    <div className="stack">
      <PageHeader title="Bid requests" kicker="Supplier" sub="Vendors invite you to price materials for their projects. Bid, update your bid while it’s open, and see the result." />
      <div className="kpis">
        <Kpi label="Waiting for your bid" value={count('todo')} tone="orange" />
        <Kpi label="Bids out" value={count('sent')} />
        <Kpi label="Won" value={count('won')} tone="green" />
      </div>
      <div className="tabs" role="group" aria-label="Filter">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {label}
            <span className="n">{count(k)}</span>
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="data" aria-label="Bid requests">
          <thead>
            <tr>
              <th scope="col">Request</th>
              <th scope="col">Vendor</th>
              <th scope="col">Due</th>
              <th scope="col">My bid</th>
              <th scope="col">
                <span className="vh">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const p = projects.get(r.project_id);
              const mine = myBid(r);
              return (
                <tr key={r.id}>
                  <td>
                    <Link to={`/supplier/bids/${r.id}`}>
                      <b>{r.title}</b>
                    </Link>
                    <span className="small muted" style={{ display: 'block' }}>
                      {p ? `${p.title} · ${TYPE_LABELS[p.type]}` : 'Project'} · {r.items.length} item{r.items.length === 1 ? '' : 's'}
                    </span>
                  </td>
                  <td className="small">{r.vendor?.company_name || r.vendor?.full_name || 'Vendor'}</td>
                  <td className="small muted">{formatDue(r.due_date)}</td>
                  <td>
                    {mine ? (
                      <span className="small">
                        <span className="num">{formatMoney(mine.amount, mine.currency)}</span> <StatusTag kind="bid" status={mine.status} />
                      </span>
                    ) : r.status === 'open' ? (
                      <span className="small muted">—</span>
                    ) : (
                      <StatusTag kind="bidRequest" status={r.status} />
                    )}
                  </td>
                  <td className="right">
                    <Link className={`btn${tab === 'todo' ? ' primary' : ''}`} to={`/supplier/bids/${r.id}`}>
                      {tab === 'todo' ? 'Bid' : tab === 'sent' ? 'Update' : 'View'}
                    </Link>
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={5} className="empty">
                  {requests.length ? 'Nothing here.' : 'No bid requests yet. You’ll get an email when a vendor invites you.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
