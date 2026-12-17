import type { TakeoffLine } from '../../../lib/api';
import { applyCard, buyQty, estimateCsv, mergeIntoCard, standardCosts, toProposalLines, totals, type CostRow } from '../estimateMath';

const line = (id: string, quantity: number, unit = 'ea', tag: string | null = null): TakeoffLine => ({
  id, project_id: 'p', org_id: 'o', position: 1, tag, category: 'window', description: `Item ${id}`, quantity, unit,
  width_in: null, height_in: null, location: null, note: null, source: 'manual', document_id: null, status: 'ok', included: true,
  created_by: null, created_at: '', updated_at: '',
});
const row = (line_id: string, kind: CostRow['kind'], per_unit: number, unit_cost: number, waste_pct = 0): CostRow =>
  ({ key: `${line_id}${kind}${unit_cost}`, line_id, kind, name: kind, per_unit, waste_pct, unit: 'ea', unit_cost });
const S = { overhead_pct: 12, margin_pct: 20, labor_rate: 90 };

test('waste only applies to materials', () => {
  expect(buyQty({ quantity: 10 }, { kind: 'material', per_unit: 2, waste_pct: 5 })).toBeCloseTo(21);
  expect(buyQty({ quantity: 10 }, { kind: 'labor', per_unit: 2, waste_pct: 5 })).toBe(20);
});

test('totals: direct, overhead on top, margin as a share of the price', () => {
  const lines = [line('a', 10, 'ea', 'W1'), line('b', 1, 'ls')];
  const rows = [row('a', 'material', 1, 100), row('a', 'labor', 2, 90), row('b', 'sub', 1, 500)];
  const t = totals(lines, rows, S);
  expect(t.material).toBe(1000);
  expect(t.labor).toBe(1800);
  expect(t.hours).toBe(20);
  expect(t.direct).toBe(3300);
  expect(t.overhead).toBeCloseTo(396);
  // (3300 × 1.12) / 0.8 = 4620
  expect(t.price).toBeCloseTo(4620, 1);
  expect(t.margin).toBeCloseTo(924, 0);
  const q = toProposalLines(lines, rows, S);
  expect(q[0]).toEqual({ description: 'W1 · Item a', quantity: 10, unit: 'ea', unit_price: 392 });
  // a lump sum
  expect(q[1]).toEqual({ description: 'Item b', quantity: 1, unit: 'ls', unit_price: 700 });
});

test('standard costs use a matching rate card item and the labor rate', () => {
  const card = { id: 'c', vendor_id: 'v', name: 'C', project_type: null, currency: 'USD', is_active: true, created_at: '', updated_at: '', items: [{ item: 'item A', unit: 'ea', price: 780 }] };
  const rows = standardCosts(line('A', 4), 92, [card]);
  expect(rows.map((r) => [r.kind, r.unit_cost])).toEqual([['material', 780], ['labor', 92]]);
  expect(standardCosts(line('x', 1, 'ls'), 92, [])).toHaveLength(1);
});

test('CSV has every component and the price', () => {
  const csv = estimateCsv([line('a', 2)], [row('a', 'material', 1, 50)], S);
  expect(csv).toContain('"Item a"');
  expect(csv).toContain('"material"');
  expect(csv.split('\r\n').at(-1)).toContain('"Price"');
});

test('loading a rate card prices costs by name; saving rates updates and adds card items', () => {
  const card = { id: 'c', vendor_id: 'v', name: 'C', project_type: null, currency: 'USD', is_active: true, created_at: '', updated_at: '',
    items: [{ item: 'Window unit', unit: 'ea', price: 780 }, { item: 'Sealant', unit: 'tube', price: 9 }] };
  const rows: CostRow[] = [
    { ...row('a', 'material', 1, 0), name: ' window  UNIT ' },
    { ...row('a', 'labor', 1.6, 92), name: 'Install', unit: 'h' },
  ];
  const loaded = applyCard(rows, card);
  expect(loaded.matched).toBe(1);
  expect(loaded.rows[0]).toMatchObject({ unit_cost: 780, unit: 'ea' });
  const m = mergeIntoCard(card.items, [{ ...loaded.rows[0]!, unit_cost: 815 }, loaded.rows[1]!, { ...loaded.rows[1]!, key: 'dup' }]);
  expect(m).toMatchObject({ updated: 1, added: 1 });
  expect(m.items).toEqual([{ item: 'Window unit', unit: 'ea', price: 815 }, { item: 'Sealant', unit: 'tube', price: 9 }, { item: 'Install', unit: 'h', price: 92 }]);
});
