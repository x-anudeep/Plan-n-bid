import type { CostKind, EstimateComponentInput, EstimateSettings, ProposalLine, RateCard, RateCardItem, TakeoffLine } from '../../lib/api';

/** A component while it's being edited (key keeps React rows stable before it has an id). */
export type CostRow = EstimateComponentInput & { key: string };

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** What to buy: line quantity × per unit, plus waste (labor and equipment carry no waste). */
export function buyQty(line: Pick<TakeoffLine, 'quantity'>, c: Pick<CostRow, 'per_unit' | 'waste_pct' | 'kind'>) {
  const waste = c.kind === 'material' ? num(c.waste_pct) : 0;
  return num(line.quantity) * num(c.per_unit) * (1 + waste / 100);
}
export const costOf = (line: Pick<TakeoffLine, 'quantity'>, c: CostRow) => buyQty(line, c) * num(c.unit_cost);

export type Totals = Record<CostKind, number> & { hours: number; direct: number; overhead: number; price: number; margin: number };

/** Sell price of a direct cost: overhead on top, then margin as a share of the price. */
export const sellOf = (direct: number, s: EstimateSettings) => (direct * (1 + num(s.overhead_pct) / 100)) / (1 - Math.min(num(s.margin_pct), 89.99) / 100);

export function lineDirect(line: TakeoffLine, rows: CostRow[]) {
  return rows.filter((c) => c.line_id === line.id).reduce((s, c) => s + costOf(line, c), 0);
}

/** Totals over the lines in the estimate. `price` is the sum of the quotation lines (rounded per unit, like the quotation). */
export function totals(lines: TakeoffLine[], rows: CostRow[], s: EstimateSettings): Totals {
  const t: Totals = { material: 0, labor: 0, equipment: 0, sub: 0, hours: 0, direct: 0, overhead: 0, price: 0, margin: 0 };
  for (const line of lines) {
    for (const c of rows.filter((x) => x.line_id === line.id)) {
      const cost = costOf(line, c);
      t[c.kind] += cost;
      if (c.kind === 'labor') t.hours += buyQty(line, c);
    }
  }
  t.direct = t.material + t.labor + t.equipment + t.sub;
  t.overhead = t.direct * (num(s.overhead_pct) / 100);
  t.price = toProposalLines(lines, rows, s).reduce((sum, l) => sum + r2(l.quantity * l.unit_price), 0);
  t.margin = t.price - t.direct - t.overhead;
  return t;
}

/** One quotation line per estimate line: its sell price spread over its quantity (a lump sum when the quantity is 0). */
export function toProposalLines(lines: TakeoffLine[], rows: CostRow[], s: EstimateSettings): ProposalLine[] {
  return lines.map((line) => {
    const sell = sellOf(lineDirect(line, rows), s);
    const qty = num(line.quantity);
    const description = [line.tag, line.description].filter(Boolean).join(' · ');
    return qty > 0
      ? { description, quantity: qty, unit: line.unit, unit_price: r2(sell / qty) }
      : { description, quantity: 1, unit: 'ls', unit_price: r2(sell) };
  });
}

let seq = 0;
export const rowKey = () => `c${++seq}`;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
/** Rate-card item named like this, from any active card. */
export function rateFor(cards: RateCard[], name: string) {
  const n = norm(name);
  for (const card of cards) {
    const hit = card.items.find((i) => norm(i.item) === n);
    if (hit) return hit;
  }
  return undefined;
}

/** Loads a rate card: every cost named like a card item takes the card's unit and price. */
export function applyCard(rows: CostRow[], card: RateCard): { rows: CostRow[]; matched: number } {
  let matched = 0;
  const out = rows.map((r) => {
    const hit = rateFor([card], r.name);
    if (!hit) return r;
    matched++;
    return { ...r, unit: hit.unit || r.unit, unit_cost: Number(hit.price) || 0 };
  });
  return { rows: out, matched };
}

/** The estimate's rates written back to a card: items with the same name get the new price and unit, new names are added. */
export function mergeIntoCard(items: RateCardItem[], rows: CostRow[]): { items: RateCardItem[]; updated: number; added: number } {
  const out = items.map((i) => ({ ...i }));
  let updated = 0;
  let added = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    const n = norm(r.name);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    const price = Math.round((Number(r.unit_cost) || 0) * 100) / 100;
    const at = out.findIndex((i) => norm(i.item) === n);
    if (at >= 0) {
      if (out[at]!.price !== price || out[at]!.unit !== r.unit) updated++;
      out[at] = { ...out[at]!, unit: r.unit || out[at]!.unit, price };
    } else {
      out.push({ item: r.name.trim(), unit: r.unit || 'ea', price });
      added++;
    }
  }
  return { items: out, updated, added };
}

/** A starting build-up for a line: the unit itself (priced from a rate card when one matches) and the install labor. */
export function standardCosts(line: TakeoffLine, laborRate: number, cards: RateCard[]): CostRow[] {
  const rate = rateFor(cards, line.description);
  const lump = line.unit === 'ls';
  return [
    { key: rowKey(), line_id: line.id, kind: 'material', name: line.description, per_unit: 1, waste_pct: 0, unit: rate?.unit || line.unit, unit_cost: rate ? Number(rate.price) || 0 : 0 },
    ...(lump ? [] : [{ key: rowKey(), line_id: line.id, kind: 'labor' as const, name: 'Install (field)', per_unit: 1, waste_pct: 0, unit: 'h', unit_cost: laborRate }]),
  ];
}

const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
/** Every line and component, for Excel. */
export function estimateCsv(lines: TakeoffLine[], rows: CostRow[], s: EstimateSettings) {
  const out = [['Item', 'Cost', 'Kind', 'Per unit', 'Waste %', 'Buy', 'Unit', 'Unit cost', 'Cost'].map(q).join(',')];
  for (const line of lines) {
    out.push([line.tag ? `${line.tag} · ${line.description}` : line.description, '', '', '', '', line.quantity, line.unit, '', r2(lineDirect(line, rows))].map(q).join(','));
    for (const c of rows.filter((x) => x.line_id === line.id)) {
      out.push(['', c.name, c.kind, c.per_unit, c.kind === 'material' ? c.waste_pct : '', r2(buyQty(line, c)), c.unit, c.unit_cost, r2(costOf(line, c))].map(q).join(','));
    }
  }
  const t = totals(lines, rows, s);
  out.push('');
  for (const [k, v] of [['Direct cost', t.direct], [`Overhead ${s.overhead_pct}%`, t.overhead], [`Margin ${s.margin_pct}%`, t.margin], ['Price', t.price]] as const) {
    out.push([k, '', '', '', '', '', '', '', r2(v)].map(q).join(','));
  }
  return '﻿' + out.join('\r\n');
}
