import type { Project } from './project.dto.js';

const COLUMNS: [string, (p: Project) => unknown][] = [
  ['Number', (p) => p.number],
  ['Project', (p) => p.name],
  ['Customer', (p) => p.customer?.name],
  ['Stage', (p) => p.stage],
  ['Estimator', (p) => p.estimator?.name ?? 'Unassigned'],
  ['Due', (p) => p.due_at?.slice(0, 10)],
  ['Value', (p) => p.value],
  ['Value is estimate', (p) => (p.value == null ? '' : p.value_is_estimate ? 'yes' : 'no')],
  ['Open items', (p) => p.open_items],
  ['Next step', (p) => p.next_step],
  ['Trade', (p) => p.trade],
  ['Job site', (p) => p.job_site],
  ['Received', (p) => p.received_at?.slice(0, 10)],
];

/** One CSV cell: quoted when needed; leading = + - @ neutralised so spreadsheets don't run formulas. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function projectsCsv(items: Project[]): string {
  const lines = [COLUMNS.map(([h]) => csvCell(h)).join(',')];
  for (const p of items) lines.push(COLUMNS.map(([, get]) => csvCell(get(p))).join(','));
  return lines.join('\r\n') + '\r\n';
}
