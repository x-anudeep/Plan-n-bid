import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  COST_KINDS,
  COST_KIND_LABELS,
  DEFAULT_ESTIMATE,
  createProposal,
  getEstimate,
  getProject,
  listRateCards,
  listTakeoff,
  saveEstimate,
  saveRateCard,
  updateDraftProposal,
  type CostKind,
  type EstimateSettings,
  type RateCard,
  type TakeoffLine,
} from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { Bar, ConfirmBar, ErrorBanner, Loading, PageHeader, Sheet, TYPE_LABELS, YouDo, errorMessage, formatMoney, useLoad } from '../../app/ui';
import { ProjectTabs } from './ProjectTabs';
import { applyCard, buyQty, costOf, estimateCsv, lineDirect, mergeIntoCard, rateFor, rowKey, sellOf, standardCosts, toProposalLines, totals, type CostRow } from './estimateMath';
import { defaultValidUntil, linesTotal, nextVersionInput } from './proposalMath';
import './vendor.css';

const MARGINS = [15, 18, 20];
const fmt = (n: number) => formatMoney(Math.round(n * 100) / 100);
const n1 = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
type Draft = { settings: EstimateSettings; rows: CostRow[] };

/** Vendor: cost build-up per takeoff item, overhead and margin, then the quotation (handoff Estimate / V3Estimate). */
export default function EstimatePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useSession();
  const edit = can('estimate.manage');
  const see = edit || can('prices.view');
  const { data, error: loadError, reload } = useLoad(async () => {
    const [project, lines, est, cards] = await Promise.all([
      getProject(id),
      listTakeoff(id),
      getEstimate(id),
      can('ratecard.manage') || can('prices.view') ? listRateCards().catch(() => [] as RateCard[]) : Promise.resolve([] as RateCard[]),
    ]);
    const settings: EstimateSettings = est.estimate
      ? { overhead_pct: Number(est.estimate.overhead_pct), margin_pct: Number(est.estimate.margin_pct), labor_rate: Number(est.estimate.labor_rate) }
      : { ...DEFAULT_ESTIMATE };
    const rows: CostRow[] = est.components.map((c) => ({
      key: c.id, line_id: c.line_id, kind: c.kind, name: c.name, per_unit: Number(c.per_unit), waste_pct: Number(c.waste_pct), unit: c.unit, unit_cost: Number(c.unit_cost),
    }));
    return { project, lines, saved: { settings, rows } as Draft, savedAt: est.estimate?.updated_at ?? null, cards: cards.filter((c) => c.is_active) };
  }, [id]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ text: string; label: string; run: () => void } | null>(null);
  const [cardId, setCardId] = useState('');
  const [newCard, setNewCard] = useState('');

  const current = draft ?? data?.saved ?? null;
  const inEstimate = useMemo(() => (data ? data.lines.filter((l) => l.included) : []), [data]);
  if (!data || !current) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the estimate…" />;
  const d: Draft = current;
  const { project: p, lines, cards } = data;
  const mine = [...p.proposals].sort((a, b) => b.version_number - a.version_number);
  const latest = mine[0];
  const projectOpen = p.status === 'submitted' || p.status === 'quoted';
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(data.saved);
  const t = totals(inEstimate, d.rows, d.settings);
  const unpriced = inEstimate.filter((l) => lineDirect(l, d.rows) <= 0);
  const left = lines.filter((l) => l.status !== 'ok').length;
  const isOpen = (lineId: string) => open[lineId] ?? true;

  if (!see) {
    return (
      <div className="stack">
        <PageHeader title="Estimate" kicker={p.title} />
        <ProjectTabs projectId={p.id} quotationId={latest?.id} />
        <p className="muted">Your role doesn’t see prices. Ask your team admin for “See prices and margins”.</p>
      </div>
    );
  }

  const set = (patch: Partial<Draft>) => setDraft({ ...d, ...patch });
  const setSettings = (patch: Partial<EstimateSettings>) => set({ settings: { ...d.settings, ...patch } });
  const setRow = (key: string, patch: Partial<CostRow>) => set({ rows: d.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  const numIn = (v: string) => (v === '' ? 0 : Number(v));
  function addRow(line: TakeoffLine, kind: CostKind) {
    const row: CostRow = { key: rowKey(), line_id: line.id, kind, name: kind === 'labor' ? 'Install (field)' : '', per_unit: 1, waste_pct: 0, unit: kind === 'labor' ? 'h' : line.unit, unit_cost: kind === 'labor' ? d.settings.labor_rate : 0 };
    // Keep a line's components together.
    const last = d.rows.map((r) => r.line_id).lastIndexOf(line.id);
    const rows = [...d.rows];
    rows.splice(last < 0 ? rows.length : last + 1, 0, row);
    set({ rows });
    setOpen({ ...open, [line.id]: true });
  }
  function fillStandard() {
    const add = unpriced.filter((l) => !d.rows.some((r) => r.line_id === l.id)).flatMap((l) => standardCosts(l, d.settings.labor_rate, cards));
    set({ rows: [...d.rows, ...add] });
  }
  function pickName(row: CostRow, name: string) {
    const hit = rateFor(cards, name);
    setRow(row.key, hit && !row.unit_cost ? { name, unit: hit.unit || row.unit, unit_cost: Number(hit.price) || 0 } : { name });
  }

  const card = cards.find((c) => c.id === cardId);
  function loadCard() {
    if (!card) return setError('Pick a rate card first.');
    const r = applyCard(d.rows, card);
    set({ rows: r.rows });
    setError(null);
    setOk(r.matched ? `Loaded ${card.name}: priced ${r.matched} cost${r.matched === 1 ? '' : 's'} whose names match the card. Save to keep them.` : `No cost here is named like an item on ${card.name}. Pick names from the list as you type to match.`);
  }
  function askSaveRates() {
    const named = d.rows.filter((r) => r.name.trim());
    if (!named.length) return setError('Add some costs first.');
    if (!card && !newCard.trim()) return setError('Pick a rate card, or name a new one.');
    const m = mergeIntoCard(card?.items ?? [], named);
    const target = card ? card.name : newCard.trim();
    setConfirm({
      text: card ? `Update ${m.updated} rate${m.updated === 1 ? '' : 's'} and add ${m.added} item${m.added === 1 ? '' : 's'} on ${target}? Everyone on your team uses this card.` : `Create the rate card “${target}” with ${m.added} item${m.added === 1 ? '' : 's'}?`,
      label: 'Save rates',
      run: () => {
        setBusy('card');
        setError(null);
        saveRateCard(card ? { ...card, items: m.items } : { name: target, project_type: p.type, currency: 'USD', is_active: true, items: m.items })
          .then(async (saved) => {
            await reload();
            setCardId(saved.id);
            setNewCard('');
            setOk(`Saved the rates to ${saved.name}.`);
          }, (e) => setError(errorMessage(e)))
          .finally(() => setBusy(null));
      },
    });
  }

  function problem() {
    for (const r of d.rows) {
      if (!r.name.trim()) return 'Name every cost (or remove the empty ones).';
      if (!(r.per_unit >= 0) || !(r.unit_cost >= 0) || !(r.waste_pct >= 0 && r.waste_pct <= 100)) return 'Costs, amounts and waste can’t be negative (waste at most 100%).';
    }
    const s = d.settings;
    if (!(s.margin_pct >= 0 && s.margin_pct < 90)) return 'Margin must be between 0 and 89%.';
    if (!(s.overhead_pct >= 0 && s.overhead_pct <= 100)) return 'Overhead must be between 0 and 100%.';
    return null;
  }

  async function save(quiet = false) {
    const why = problem();
    if (why) {
      setError(why);
      return false;
    }
    setBusy('save');
    setError(null);
    setOk(null);
    try {
      await saveEstimate(id, d.settings, d.rows.map(({ key: _k, ...c }) => ({ ...c, name: c.name.trim(), unit: c.unit.trim() || 'ea' })));
      await reload();
      setDraft(null);
      if (!quiet) setOk('Estimate saved.');
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function makeQuotation() {
    if (dirty && !(await save(true))) return;
    setBusy('quote');
    setError(null);
    try {
      const qLines = toProposalLines(inEstimate, d.rows, d.settings);
      const amount = linesTotal(qLines);
      let target: string;
      if (latest?.status === 'draft') {
        await updateDraftProposal(latest.id, { data: { ...latest.data, lines: qLines }, amount });
        target = latest.id;
      } else {
        const base = latest ? nextVersionInput(latest) : { project_id: p.id, currency: 'USD', data: {}, valid_until: defaultValidUntil() };
        const created = await createProposal({ ...base, data: { ...base.data, lines: qLines }, amount });
        target = created.id;
      }
      navigate(`/vendor/proposals/${target}`, { state: { ok: `Quotation filled in from the estimate: ${formatMoney(amount)}. Check the wording, then send it.` } });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  }
  function askQuotation() {
    const what = latest?.status === 'draft' ? `This replaces the line items of draft v${latest.version_number} with ${inEstimate.length} items from the estimate.` : latest ? `This starts v${latest.version_number + 1} of your quotation with ${inEstimate.length} items from the estimate.` : `This starts your quotation with ${inEstimate.length} items from the estimate.`;
    setConfirm({ text: `${what}${unpriced.length ? ` ${unpriced.length} item${unpriced.length === 1 ? ' has' : 's have'} no cost yet and will show $0.` : ''}`, label: 'Make quotation', run: () => void makeQuotation() });
  }

  function download() {
    const blob = new Blob([estimateCsv(inEstimate, d.rows, d.settings)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${p.title.replace(/[^\w-]+/g, '-')}-estimate.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const cell = (row: CostRow, k: 'per_unit' | 'waste_pct' | 'unit_cost', label: string) => (
    <input className="input cell right" type="number" min={0} step="any" aria-label={label} disabled={!edit} value={row[k]} onChange={(e) => setRow(row.key, { [k]: numIn(e.target.value) })} />
  );

  return (
    <div className="stack">
      <Link to="/vendor/projects" className="back-link">
        ← Projects
      </Link>
      <PageHeader
        title={`Estimate: ${fmt(t.price)}${p.client?.company_name ? ` for ${p.client.company_name}` : ''}.`}
        kicker={
          <>
            {p.title} · {TYPE_LABELS[p.type]}
          </>
        }
      />
      <ProjectTabs projectId={p.id} quotationId={latest?.id} takeoffDone={lines.length > 0 && left === 0} estimateDone={!!data.savedAt && !dirty && unpriced.length === 0 && inEstimate.length > 0} />
      {error && <ErrorBanner error={error} />}
      {ok && <div className="banner banner--ok">{ok}</div>}
      {left > 0 && (
        <div className="banner banner--warn">
          <span>
            {left} takeoff item{left === 1 ? '' : 's'} still need{left === 1 ? 's' : ''} checking. <Link to={`/vendor/projects/${p.id}/takeoff`}>Check the takeoff</Link>
          </span>
        </div>
      )}
      {confirm && (
        <ConfirmBar
          text={confirm.text}
          label={confirm.label}
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            c.run();
          }}
        />
      )}
      <YouDo>check the rates (blue cells are yours), set the margin, then make the quotation.</YouDo>

      {!inEstimate.length ? (
        <p className="muted">
          Nothing to estimate yet. <Link to={`/vendor/projects/${p.id}/takeoff`}>Add items on the takeoff</Link> first.
        </p>
      ) : (
        <div className="est-layout">
          <section>
            <Sheet
              right={
                <span className="row-actions">
                  <button type="button" className="btn ghost" onClick={() => setOpen(Object.fromEntries(inEstimate.map((l) => [l.id, true])))}>
                    Expand all
                  </button>
                  <button type="button" className="btn ghost" onClick={() => setOpen(Object.fromEntries(inEstimate.map((l) => [l.id, false])))}>
                    Collapse all
                  </button>
                </span>
              }
            >
              Cost build-up
            </Sheet>
            {edit && unpriced.some((l) => !d.rows.some((r) => r.line_id === l.id)) && (
              <div className="banner banner--info">
                <span>
                  {unpriced.length} item{unpriced.length === 1 ? ' has' : 's have'} no costs yet.
                </span>
                <button type="button" className="btn" onClick={fillStandard}>
                  Add unit + install to each{cards.length ? ' (rate card prices where names match)' : ''}
                </button>
              </div>
            )}
            {(cards.length > 0 || can('ratecard.manage')) && (
              <div className="row-actions est-cards" aria-label="Rate cards">
                <select className="select" aria-label="Rate card" value={cardId} onChange={(e) => setCardId(e.target.value)}>
                  <option value="">{cards.length ? 'Rate card…' : 'No rate cards yet'}</option>
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.items.length})
                    </option>
                  ))}
                </select>
                {edit && (
                  <button type="button" className="btn" disabled={!card} onClick={loadCard}>
                    Load rate card
                  </button>
                )}
                {edit && can('ratecard.manage') && (
                  <>
                    {!card && <input className="input" style={{ width: 180 }} aria-label="New rate card name" placeholder="or a new card’s name" value={newCard} onChange={(e) => setNewCard(e.target.value)} />}
                    <button type="button" className="btn ghost" disabled={!!busy || (!card && !newCard.trim())} onClick={askSaveRates}>
                      {busy === 'card' ? 'Saving…' : 'Save rates to card'}
                    </button>
                  </>
                )}
                <Link className="small" to="/vendor/rate-cards">
                  Edit rate cards
                </Link>
              </div>
            )}
            <datalist id="rate-items">
              {cards.flatMap((c) => c.items.map((i) => <option key={`${c.id}-${i.item}`} value={i.item} />))}
            </datalist>
            <div className="table-wrap">
              <table className="data lines est" aria-label="Estimate">
                <thead>
                  <tr>
                    <th scope="col">Item / cost</th>
                    <th scope="col" style={{ width: 120 }}>
                      Kind
                    </th>
                    <th scope="col" className="right" style={{ width: 90 }}>
                      Per unit
                    </th>
                    <th scope="col" className="right" style={{ width: 80 }}>
                      Waste %
                    </th>
                    <th scope="col" className="right" style={{ width: 100 }}>
                      Buy
                    </th>
                    <th scope="col" style={{ width: 70 }}>
                      Unit
                    </th>
                    <th scope="col" className="right" style={{ width: 110 }}>
                      Unit cost
                    </th>
                    <th scope="col" className="right" style={{ width: 110 }}>
                      Cost
                    </th>
                    <th scope="col" style={{ width: 40 }}>
                      <span className="vh">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {inEstimate.map((line) => {
                    const rows = d.rows.filter((r) => r.line_id === line.id);
                    const direct = lineDirect(line, d.rows);
                    const o = isOpen(line.id);
                    return [
                      <tr key={line.id} className="par">
                        <td colSpan={4}>
                          <button type="button" className="btn ghost chev" aria-expanded={o} aria-label={`${o ? 'Collapse' : 'Expand'} ${line.description}`} onClick={() => setOpen({ ...open, [line.id]: !o })}>
                            {o ? '▾' : '▸'}
                          </button>
                          <b>
                            {line.tag ? `${line.tag} · ` : ''}
                            {line.description}
                          </b>
                          <span className="small muted">
                            {' '}
                            · {line.quantity.toLocaleString('en-US')} {line.unit}
                            {direct > 0 && line.quantity > 0 ? ` · ${fmt(direct / line.quantity)} / ${line.unit} cost` : ''}
                          </span>
                        </td>
                        <td colSpan={3} className="right small muted">
                          sells at {fmt(sellOf(direct, d.settings))}
                        </td>
                        <td className="right num">
                          <b>{fmt(direct)}</b>
                        </td>
                        <td />
                      </tr>,
                      ...(o
                        ? rows.map((r) => (
                            <tr key={r.key} className="child">
                              <td>
                                <input className="input cell" aria-label="Cost name" list="rate-items" disabled={!edit} value={r.name} placeholder="e.g. Window unit, factory" onChange={(e) => pickName(r, e.target.value)} />
                              </td>
                              <td>
                                <select className="input cell" aria-label="Kind" disabled={!edit} value={r.kind} onChange={(e) => setRow(r.key, { kind: e.target.value as CostKind })}>
                                  {COST_KINDS.map((k) => (
                                    <option key={k} value={k}>
                                      {COST_KIND_LABELS[k]}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td>{cell(r, 'per_unit', 'Per unit')}</td>
                              <td>{r.kind === 'material' ? cell(r, 'waste_pct', 'Waste %') : null}</td>
                              <td className="right num small">{n1(buyQty(line, r))}</td>
                              <td>
                                <input className="input cell" aria-label="Unit" disabled={!edit} value={r.unit} onChange={(e) => setRow(r.key, { unit: e.target.value })} />
                              </td>
                              <td>{cell(r, 'unit_cost', 'Unit cost')}</td>
                              <td className="right num">{fmt(costOf(line, r))}</td>
                              <td>
                                {edit && (
                                  <button type="button" className="btn ghost" aria-label={`Remove ${r.name || 'cost'}`} onClick={() => set({ rows: d.rows.filter((x) => x.key !== r.key) })}>
                                    ×
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        : []),
                      ...(o && edit
                        ? [
                            <tr key={`${line.id}-add`} className="child add">
                              <td colSpan={9}>
                                <span className="small muted">Add: </span>
                                {COST_KINDS.map((k) => (
                                  <button key={k} type="button" className="btn ghost" onClick={() => addRow(line, k)}>
                                    + {COST_KIND_LABELS[k]}
                                  </button>
                                ))}
                              </td>
                            </tr>,
                          ]
                        : []),
                    ];
                  })}
                </tbody>
              </table>
            </div>
            {lines.length > inEstimate.length && (
              <p className="small muted">
                {lines.length - inEstimate.length} takeoff item{lines.length - inEstimate.length === 1 ? ' is' : 's are'} unticked and not in this estimate.
              </p>
            )}
          </section>

          <aside className="card summary est-sum" aria-label="Totals">
            <h2 className="small kicker" style={{ marginTop: 0 }}>
              Totals
            </h2>
            <dl>
              <dt>Materials</dt>
              <dd className="num">{fmt(t.material)}</dd>
              <dt>Labor ({n1(t.hours)} h)</dt>
              <dd className="num">{fmt(t.labor)}</dd>
              <dt>Equipment</dt>
              <dd className="num">{fmt(t.equipment)}</dd>
              <dt>Subcontract</dt>
              <dd className="num">{fmt(t.sub)}</dd>
              <dt>
                <b>Direct cost</b>
              </dt>
              <dd className="num">
                <b>{fmt(t.direct)}</b>
              </dd>
              <dt>
                <label htmlFor="oh">Overhead %</label>
              </dt>
              <dd>
                <input id="oh" className="input cell right" type="number" min={0} max={100} step="any" disabled={!edit} value={d.settings.overhead_pct} onChange={(e) => setSettings({ overhead_pct: numIn(e.target.value) })} />
                <span className="small muted num">{fmt(t.overhead)}</span>
              </dd>
              <dt>
                <label htmlFor="mg">Margin %</label>
              </dt>
              <dd>
                <span className="chips" role="group" aria-label="Margin presets">
                  {MARGINS.map((m) => (
                    <button key={m} type="button" className="chip" aria-pressed={d.settings.margin_pct === m} disabled={!edit} onClick={() => setSettings({ margin_pct: m })}>
                      {m}%
                    </button>
                  ))}
                </span>
                <input id="mg" className="input cell right" type="number" min={0} max={89} step="any" disabled={!edit} value={d.settings.margin_pct} onChange={(e) => setSettings({ margin_pct: numIn(e.target.value) })} />
                <span className="small muted num">{fmt(t.margin)}</span>
              </dd>
              <dt>
                <label htmlFor="lr">Labor rate / h</label>
              </dt>
              <dd>
                <input id="lr" className="input cell right" type="number" min={0} step="any" disabled={!edit} value={d.settings.labor_rate} onChange={(e) => setSettings({ labor_rate: numIn(e.target.value) })} />
                <span className="small muted">for new labor lines</span>
              </dd>
              <dt className="est-price">Price</dt>
              <dd className="est-price num">{fmt(t.price)}</dd>
            </dl>
          </aside>
        </div>
      )}

      <Bar text={dirty ? 'You have unsaved changes.' : data.savedAt ? 'Saved.' : 'Not saved yet.'}>
        <button type="button" className="btn ghost" onClick={download} disabled={!inEstimate.length}>
          Download for Excel
        </button>
        {edit && (
          <button type="button" className="btn" disabled={!!busy || !dirty} onClick={() => void save()}>
            {busy === 'save' ? 'Saving…' : 'Save'}
          </button>
        )}
        {edit && can('proposal.create') && projectOpen && (
          <button type="button" className="btn primary" disabled={!!busy || !inEstimate.length} onClick={askQuotation}>
            {busy === 'quote' ? 'Making it…' : latest?.status === 'draft' ? `Update quotation v${latest.version_number}` : 'Make quotation'}
          </button>
        )}
      </Bar>
    </div>
  );
}
