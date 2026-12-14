import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getBidRequest, listProjectDocuments, submitBid, supplierProjects, type Bid, type BidRequestWithRefs } from '../../lib/api';
import { DocumentList, ErrorBanner, Loading, PageHeader, StatusTag, TYPE_LABELS, errorMessage, formatDate, formatDue, formatMoney, useLoad } from '../../app/ui';
import { bidTotal, latestBids, unitPrice } from '../bids/bidMath';
import '../vendor/vendor.css';

type Form = { prices: string[]; lead: string; notes: string; currency: string };
const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'MXN'];

function formFrom(r: BidRequestWithRefs, last: Bid | undefined): Form {
  return {
    prices: r.items.map((it, i) => {
      const u = last ? unitPrice(last, i, it) : null;
      return u == null ? '' : String(u);
    }),
    lead: last?.data?.lead_time_days != null ? String(last.data.lead_time_days) : '',
    notes: last?.notes ?? '',
    currency: last?.currency ?? 'USD',
  };
}

/** Supplier: see the request, the plans and the project (no client details), price each item, bid again to update. */
export default function SupplierBidPage() {
  const { id = '' } = useParams();
  const { data, error: loadError, reload } = useLoad(async () => {
    const request = await getBidRequest(id);
    const [projects, docs] = await Promise.all([supplierProjects(), listProjectDocuments(request.project_id)]);
    return { request, project: projects.find((p) => p.id === request.project_id) ?? null, docs };
  }, [id]);
  const [form, setForm] = useState<Form | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  if (!data) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the bid request…" />;
  const { request: r, project, docs } = data;
  const mine = [...r.bids].sort((a, b) => b.version_number - a.version_number);
  const last = latestBids(r.bids)[0];
  const f = form ?? formFrom(r, last);
  const units = f.prices.map((p) => (p.trim() === '' || Number.isNaN(Number(p)) ? null : Number(p)));
  const missing = units.some((u) => u == null || u < 0);
  const total = bidTotal(r.items, units);
  const isOpen = r.status === 'open';
  const vendor = r.vendor?.company_name || r.vendor?.full_name || 'The vendor';

  async function send() {
    setTried(true);
    if (missing || busy) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const b = await submitBid({
        bid_request_id: r.id,
        amount: total,
        currency: f.currency,
        notes: f.notes.trim() || null,
        data: {
          prices: r.items.map((it, i) => ({ item: it.item, unit_price: units[i] ?? 0 })),
          lead_time_days: f.lead.trim() === '' ? null : Number(f.lead),
        },
      });
      setOk(`Bid v${b.version_number} sent for ${formatMoney(b.amount, b.currency)}. ${vendor} has been emailed.`);
      setForm(null);
      setTried(false);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Link to="/supplier/bids" className="back-link">
        ← Bid requests
      </Link>
      <PageHeader
        title={r.title}
        kicker={`${vendor} · due ${formatDue(r.due_date)}`}
        actions={<StatusTag kind="bidRequest" status={r.status} />}
      />
      {ok && (
        <div className="banner banner--ok" role="status">
          {ok}
        </div>
      )}
      {error && <ErrorBanner error={error} />}
      {last?.status === 'accepted' && <div className="banner banner--ok">{vendor} selected your bid of {formatMoney(last.amount, last.currency)}.</div>}
      {last?.status === 'rejected' && <div className="banner banner--info">{vendor} chose another bid this time.</div>}
      {!isOpen && last?.status !== 'accepted' && last?.status !== 'rejected' && <div className="banner banner--info">This request is {r.status} and no longer takes bids.</div>}

      <div className="two-col">
        <div className="stack">
          <section className="form-section">
            <h2>
              <span className="step">01</span> Your prices
            </h2>
            <div className="table-wrap">
              <table className="data lines" aria-label="Items">
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col" className="right">
                      Qty
                    </th>
                    <th scope="col" className="right" style={{ width: 150 }}>
                      Unit price
                    </th>
                    <th scope="col" className="right" style={{ width: 130 }}>
                      Line
                    </th>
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
                      <td>
                        <input
                          className="input cell right"
                          type="number"
                          min={0}
                          step="0.01"
                          value={f.prices[i] ?? ''}
                          disabled={!isOpen || busy}
                          aria-label={`Unit price for ${it.item}`}
                          aria-invalid={tried && units[i] == null}
                          onChange={(e) => setForm({ ...f, prices: f.prices.map((p, j) => (j === i ? e.target.value : p)) })}
                        />
                      </td>
                      <td className="right num">{units[i] == null ? '—' : formatMoney(units[i]! * (Number(it.quantity) || 0), f.currency)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={3}>
                      <b>Total</b>
                    </td>
                    <td className="right">
                      <b>{formatMoney(total, f.currency)}</b>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="fields" style={{ marginTop: 12 }}>
              <label className="field">
                <span>Lead time in days (optional)</span>
                <input className="input" type="number" min={0} value={f.lead} disabled={!isOpen || busy} onChange={(e) => setForm({ ...f, lead: e.target.value })} />
              </label>
              <label className="field">
                <span>Currency</span>
                <select className="select" value={f.currency} disabled={!isOpen || busy} onChange={(e) => setForm({ ...f, currency: e.target.value })}>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field" style={{ marginTop: 12 }}>
              <span>Notes for the vendor (optional)</span>
              <textarea className="input" value={f.notes} disabled={!isOpen || busy} onChange={(e) => setForm({ ...f, notes: e.target.value })} placeholder="Substitutions, delivery, validity…" />
            </label>
            {tried && missing && (
              <p className="error-text small" role="alert">
                Enter a unit price for every item (0 is allowed).
              </p>
            )}
            {isOpen && (
              <div className="form-actions" style={{ marginTop: 12 }}>
                <button type="button" className="btn primary" disabled={busy} onClick={() => void send()}>
                  {busy ? 'Sending…' : last ? `Send updated bid (v${last.version_number + 1})` : 'Send bid'}
                </button>
                {last && <span className="small muted">Your earlier bid is replaced; the vendor sees only the newest.</span>}
              </div>
            )}
          </section>
          <section>
            <h2 className="section-title">
              Plans <span className="count">{docs.length}</span>
            </h2>
            <DocumentList docs={docs} showExtraction={false} empty="The vendor’s project has no plan files." />
          </section>
        </div>
        <aside className="stack">
          {project && (
            <section className="card summary">
              <h2 className="small kicker" style={{ marginTop: 0 }}>
                Project
              </h2>
              <dl>
                <dt>Name</dt>
                <dd>{project.title}</dd>
                <dt>Type</dt>
                <dd>{TYPE_LABELS[project.type]}</dd>
                <dt>Site</dt>
                <dd>{project.address || '—'}</dd>
                {project.description && (
                  <>
                    <dt>Notes</dt>
                    <dd style={{ whiteSpace: 'pre-wrap' }}>{project.description}</dd>
                  </>
                )}
              </dl>
            </section>
          )}
          <section className="card">
            <h2 className="small kicker" style={{ marginTop: 0 }}>
              My bids
            </h2>
            {mine.length ? (
              <ul className="docs">
                {mine.map((b) => (
                  <li key={b.id}>
                    <span className="grow">
                      v{b.version_number} <span className="num">{formatMoney(b.amount, b.currency)}</span>
                      <span className="small muted" style={{ display: 'block' }}>
                        {formatDate(b.created_at)}
                      </span>
                    </span>
                    <StatusTag kind="bid" status={b.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">You haven’t bid yet.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
