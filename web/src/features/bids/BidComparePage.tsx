import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { awardBid, closeBidRequest, getBidRequest, inviteSuppliers, listSuppliers, type BidWithSupplier } from '../../lib/api';
import { ConfirmBar, ErrorBanner, Loading, PageHeader, StatusTag, errorMessage, formatDate, formatDue, formatMoney, useLoad } from '../../app/ui';
import { latestBids, supplierName, unitPrice } from './bidMath';
import '../vendor/vendor.css';

/** Vendor: compare suppliers' current bids item by item, award one or close (handoff PACompare). */
export default function BidComparePage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const { data, error: loadError, reload } = useLoad(async () => {
    const [request, suppliers] = await Promise.all([getBidRequest(id), listSuppliers()]);
    return { request, suppliers };
  }, [id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>((location.state as { ok?: string } | null)?.ok ?? null);
  const [confirm, setConfirm] = useState<{ kind: 'award'; bid: BidWithSupplier } | { kind: 'close' } | null>(null);
  const [invite, setInvite] = useState<string[]>([]);

  if (!data) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the bid request…" />;
  const { request: r, suppliers } = data;
  const current = latestBids(r.bids);
  const isOpen = r.status === 'open';
  const invitedIds = new Set(r.bid_request_suppliers.map((s) => s.supplier_id));
  const notInvited = suppliers.filter((s) => !invitedIds.has(s.id));
  const bidders = new Set(current.map((b) => b.supplier_id));
  const cheapest = current.find((b) => b.status === 'submitted' || b.status === 'accepted');

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await fn();
      setOk(done);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  return (
    <div className="stack">
      <Link to="/vendor/bids" className="back-link">
        ← Bid requests
      </Link>
      <PageHeader
        title={r.title}
        kicker={
          <>
            <Link to={`/vendor/projects/${r.project_id}`}>{r.project?.title ?? 'Project'}</Link> · due {formatDue(r.due_date)} · sent {formatDate(r.created_at)}
          </>
        }
        actions={
          <>
            <StatusTag kind="bidRequest" status={r.status} />
            {isOpen && (
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirm({ kind: 'close' })}>
                Close without awarding
              </button>
            )}
          </>
        }
      />
      {ok && (
        <div className="banner banner--ok" role="status">
          {ok}
        </div>
      )}
      {error && <ErrorBanner error={error} />}
      {confirm?.kind === 'award' && (
        <ConfirmBar
          text={`Award to ${supplierName(confirm.bid)} for ${formatMoney(confirm.bid.amount, confirm.bid.currency)}? The other suppliers are told they weren’t selected, and the request closes.`}
          label="Award"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void run(() => awardBid(confirm.bid.id), `Awarded to ${supplierName(confirm.bid)}. Everyone has been emailed.`)}
        />
      )}
      {confirm?.kind === 'close' && (
        <ConfirmBar
          text="Close this request without awarding? Invited suppliers are emailed and can no longer bid."
          label="Close request"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void run(() => closeBidRequest(r.id), 'Closed. Suppliers have been emailed.')}
        />
      )}

      <section>
        <h2 className="section-title">
          Compare <span className="count">{current.length} bid{current.length === 1 ? '' : 's'}</span>
        </h2>
        <div className="table-wrap">
          <table className="data" aria-label="Compare bids">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" className="right">
                  Qty
                </th>
                {current.map((b) => (
                  <th key={b.id} scope="col" className="right">
                    {supplierName(b)}
                    <span className="small muted" style={{ display: 'block', fontWeight: 400 }}>
                      v{b.version_number} · {formatDate(b.created_at)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.items.map((it, i) => (
                <tr key={i}>
                  <td>
                    {it.item}
                    {it.spec && <span className="small muted" style={{ display: 'block' }}>{it.spec}</span>}
                  </td>
                  <td className="right num">
                    {it.quantity} {it.unit}
                  </td>
                  {current.map((b) => {
                    const u = unitPrice(b, i, it);
                    return (
                      <td key={b.id} className="right num">
                        {u == null ? '—' : `${formatMoney(u, b.currency)} · ${formatMoney(u * (Number(it.quantity) || 0), b.currency)}`}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td colSpan={2}>
                  <b>Total</b>
                </td>
                {current.map((b) => (
                  <td key={b.id} className="right">
                    <b>{formatMoney(b.amount, b.currency)}</b>
                    {b.id === cheapest?.id && current.length > 1 && <span className="small muted" style={{ display: 'block' }}>lowest</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <td colSpan={2} className="small muted">
                  Lead time · notes
                </td>
                {current.map((b) => (
                  <td key={b.id} className="right small">
                    {b.data?.lead_time_days != null ? `${b.data.lead_time_days} days` : '—'}
                    {b.notes && <span className="muted" style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{b.notes}</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <td colSpan={2} />
                {current.map((b) => (
                  <td key={b.id} className="right">
                    {isOpen && b.status === 'submitted' ? (
                      <button type="button" className="btn primary" disabled={busy} onClick={() => setConfirm({ kind: 'award', bid: b })}>
                        Award
                      </button>
                    ) : (
                      <StatusTag kind="bid" status={b.status} />
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        {!current.length && <p className="muted">No bids yet. Invited suppliers were emailed.</p>}
      </section>

      <div className="two-col" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
        <section className="card">
          <h2 className="small kicker" style={{ marginTop: 0 }}>
            Invited suppliers
          </h2>
          <ul className="docs">
            {r.bid_request_suppliers.map((s) => (
              <li key={s.supplier_id}>
                <span className="grow">{s.supplier?.company_name || s.supplier?.full_name || 'Supplier'}</span>
                <span className="small muted">{bidders.has(s.supplier_id) ? 'bid received' : `invited ${formatDate(s.invited_at)}`}</span>
              </li>
            ))}
          </ul>
          {isOpen && notInvited.length > 0 && (
            <div className="stack" style={{ gap: 8, marginTop: 14 }}>
              <span className="small muted">Invite more</span>
              {notInvited.map((s) => (
                <label key={s.id} className="check">
                  <input type="checkbox" checked={invite.includes(s.id)} onChange={() => setInvite((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]))} />
                  {s.company_name || s.full_name || s.email}
                </label>
              ))}
              <button
                type="button"
                className="btn"
                disabled={!invite.length || busy}
                onClick={() => void run(async () => { await inviteSuppliers(r.id, invite); setInvite([]); }, 'Invited. They’ve been emailed.')}
              >
                Invite {invite.length || ''}
              </button>
            </div>
          )}
        </section>
        <section className="card">
          <h2 className="small kicker" style={{ marginTop: 0 }}>
            Bid history
          </h2>
          {r.bids.length ? (
            <ul className="docs">
              {[...r.bids]
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .map((b) => (
                  <li key={b.id}>
                    <span className="grow">
                      {supplierName(b)} v{b.version_number} <span className="num">{formatMoney(b.amount, b.currency)}</span>
                      <span className="small muted" style={{ display: 'block' }}>
                        {formatDate(b.created_at)}
                      </span>
                    </span>
                    <StatusTag kind="bid" status={b.status} />
                  </li>
                ))}
            </ul>
          ) : (
            <p className="muted small">Nothing yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
