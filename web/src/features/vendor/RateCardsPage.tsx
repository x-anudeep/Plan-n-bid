import { useState } from 'react';
import { deleteRateCard, listRateCards, PROJECT_TYPES, saveRateCard, type ProjectType, type RateCard, type RateCardItem } from '../../lib/api';
import { ConfirmBar, ErrorBanner, Loading, PageHeader, TYPE_LABELS, errorMessage, formatDate, useLoad } from '../../app/ui';
import './vendor.css';

type Form = { id?: string; name: string; project_type: ProjectType | ''; currency: string; is_active: boolean; items: RateCardItem[] };
const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'MXN'];
const blank = (): Form => ({ name: '', project_type: '', currency: 'USD', is_active: true, items: [{ item: '', unit: 'ea', price: 0 }] });
const toForm = (c: RateCard): Form => ({ id: c.id, name: c.name, project_type: c.project_type ?? '', currency: c.currency, is_active: c.is_active, items: c.items.map((i) => ({ ...i })) });

/** Vendor-private price lists, used to price proposal lines (no handoff prototype; V3Estimate grid). */
export default function RateCardsPage() {
  const { data: cards, error: loadError, reload } = useLoad(() => listRateCards(), []);
  const [form, setForm] = useState<Form | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!cards) return <Loading error={loadError} onRetry={() => void reload()} what="Loading rate cards…" />;

  const items = form?.items.filter((i) => i.item.trim()) ?? [];
  const problem = !form ? null : !form.name.trim() ? 'Give the card a name.' : !items.length ? 'Add at least one item.' : null;
  const setItem = (i: number, patch: Partial<RateCardItem>) => form && setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  async function save() {
    setTried(true);
    if (!form || problem) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await saveRateCard({
        ...(form.id ? { id: form.id } : {}),
        name: form.name.trim(),
        project_type: form.project_type || null,
        currency: form.currency,
        is_active: form.is_active,
        items: items.map((i) => ({ item: i.item.trim(), unit: i.unit.trim() || 'ea', price: Number(i.price) || 0 })),
      });
      setForm(toForm(saved));
      setTried(false);
      setOk(`Saved ${saved.name}.`);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <PageHeader
        title="Rate cards"
        kicker="Vendor · only you see these"
        sub="Your prices per item. In a proposal, pick a card to price lines whose item names match."
        actions={
          <button type="button" className="btn primary" onClick={() => { setForm(blank()); setTried(false); setOk(null); setError(null); }}>
            New rate card
          </button>
        }
      />
      {ok && (
        <div className="banner banner--ok" role="status">
          {ok}
        </div>
      )}
      {error && <ErrorBanner error={error} />}
      <div className="two-col" style={{ gridTemplateColumns: '300px minmax(0, 1fr)' }}>
        <ul className="card-list" aria-label="Rate cards">
          {cards.map((c) => (
            <li key={c.id}>
              <button type="button" aria-current={form?.id === c.id} onClick={() => { setForm(toForm(c)); setTried(false); setOk(null); setConfirmDelete(false); }}>
                <span>
                  <b>{c.name}</b>
                  <span className="small muted" style={{ display: 'block' }}>
                    {c.project_type ? TYPE_LABELS[c.project_type] : 'Any type'} · {c.items.length} item{c.items.length === 1 ? '' : 's'} · {c.currency}
                  </span>
                </span>
                <span className="small muted">{c.is_active ? formatDate(c.updated_at) : 'Off'}</span>
              </button>
            </li>
          ))}
          {!cards.length && <li className="muted small">No rate cards yet.</li>}
        </ul>
        {form ? (
          <section className="form-section stack" style={{ gap: 14 }} aria-label="Edit rate card">
            {confirmDelete && form.id && (
              <ConfirmBar
                text={`Delete ${form.name}? Proposals already priced with it keep their prices.`}
                label="Delete"
                busy={busy}
                onCancel={() => setConfirmDelete(false)}
                onConfirm={() =>
                  void (async () => {
                    setBusy(true);
                    try {
                      await deleteRateCard(form.id!);
                      setForm(null);
                      setOk('Rate card deleted.');
                      await reload();
                    } catch (e) {
                      setError(errorMessage(e));
                    } finally {
                      setBusy(false);
                      setConfirmDelete(false);
                    }
                  })()
                }
              />
            )}
            <div className="fields">
              <label className="field">
                <span>Name</span>
                <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Standard windows 2027" />
              </label>
              <label className="field">
                <span>For</span>
                <select className="select" value={form.project_type} onChange={(e) => setForm({ ...form, project_type: e.target.value as ProjectType | '' })}>
                  <option value="">Any project type</option>
                  {PROJECT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Currency</span>
                <select className="select" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="check">
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
              Offer this card in proposals
            </label>
            <div className="table-wrap">
              <table className="data lines" aria-label="Items">
                <thead>
                  <tr>
                    <th scope="col">Item (match the proposal line wording)</th>
                    <th scope="col" style={{ width: 90 }}>
                      Unit
                    </th>
                    <th scope="col" className="right" style={{ width: 130 }}>
                      Price
                    </th>
                    <th scope="col" style={{ width: 40 }}>
                      <span className="vh">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {form.items.map((it, i) => (
                    <tr key={i}>
                      <td>
                        <input className="input cell" value={it.item} aria-label={`Item ${i + 1}`} onChange={(e) => setItem(i, { item: e.target.value })} />
                      </td>
                      <td>
                        <input className="input cell" value={it.unit} aria-label={`Unit ${i + 1}`} onChange={(e) => setItem(i, { unit: e.target.value })} />
                      </td>
                      <td>
                        <input className="input cell right" type="number" min={0} step="0.01" value={it.price} aria-label={`Price ${i + 1}`} onChange={(e) => setItem(i, { price: e.target.value === '' ? 0 : Number(e.target.value) })} />
                      </td>
                      <td>
                        <button type="button" className="btn ghost" aria-label={`Remove item ${i + 1}`} onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}>
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => setForm({ ...form, items: [...form.items, { item: '', unit: 'ea', price: 0 }] })}>
                Add item
              </button>
            </div>
            {tried && problem && <p className="error-text small">{problem}</p>}
            <div className="form-actions">
              <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
                {busy ? 'Saving…' : 'Save rate card'}
              </button>
              {form.id && (
                <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>
                  Delete
                </button>
              )}
            </div>
          </section>
        ) : (
          <p className="muted">Pick a rate card, or create one.</p>
        )}
      </div>
    </div>
  );
}
