import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listBidRequests, type BidRequestStatus } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { Loading, PageHeader, StatusTag, formatDue, formatMoney, useLoad } from '../../app/ui';
import { latestBids } from './bidMath';

type Tab = BidRequestStatus | 'all';
const TABS: [Tab, string][] = [
  ['open', 'Open'],
  ['awarded', 'Awarded'],
  ['closed', 'Closed'],
  ['all', 'All'],
];

/** Vendor: bid requests sent to suppliers (handoff BidsList). */
export default function BidRequestsPage() {
  const { can } = useSession();
  const { data, error, reload } = useLoad(() => listBidRequests(), []);
  const [tab, setTab] = useState<Tab>('open');
  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Loading bid requests…" />;
  const shown = data.filter((r) => tab === 'all' || r.status === tab);

  return (
    <div className="stack">
      <PageHeader
        title="Bid requests"
        kicker="Vendor · raw materials"
        sub="Ask approved suppliers to price materials for a project, compare their bids and award one."
        actions={
          can('bid_request.create') ? (
            <Link className="btn primary" to="/vendor/bids/new">
              New bid request
            </Link>
          ) : null
        }
      />
      <div className="tabs" role="group" aria-label="Filter">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {label}
            <span className="n">{data.filter((r) => k === 'all' || r.status === k).length}</span>
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="data" aria-label="Bid requests">
          <thead>
            <tr>
              <th scope="col">Request</th>
              <th scope="col">Due</th>
              <th scope="col" className="right">
                Bids
              </th>
              <th scope="col" className="right">
                Lowest
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const latest = latestBids(r.bids);
              return (
                <tr key={r.id}>
                  <td>
                    <Link to={`/vendor/bids/${r.id}`}>
                      <b>{r.title}</b>
                    </Link>
                    <span className="small muted" style={{ display: 'block' }}>
                      {r.project?.title ?? 'Project'} · {r.items.length} item{r.items.length === 1 ? '' : 's'}
                    </span>
                  </td>
                  <td className="small muted">{formatDue(r.due_date)}</td>
                  <td className="right num">
                    {latest.length} / {r.bid_request_suppliers.length}
                  </td>
                  <td className="right num">{latest[0] ? formatMoney(latest[0].amount, latest[0].currency) : '—'}</td>
                  <td>
                    <StatusTag kind="bidRequest" status={r.status} />
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={5} className="empty">
                  {data.length ? 'Nothing here.' : 'No bid requests yet. Start one from a project, or with New bid request.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="small muted">Bids: suppliers who bid / suppliers invited. Lowest: the cheapest current bid.</p>
    </div>
  );
}
