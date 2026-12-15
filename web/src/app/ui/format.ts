const moneyFmt = new Map<string, Intl.NumberFormat>();

/** "$9,800" (cents only when there are some). */
export function formatMoney(v: number | null | undefined, currency = 'USD') {
  if (v == null) return '—';
  const whole = Number.isInteger(v);
  const key = `${currency}:${whole}`;
  let f = moneyFmt.get(key);
  if (!f) {
    f = new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    moneyFmt.set(key, f);
  }
  return f.format(v);
}

export function formatCompactMoney(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (v >= 1_000) return `$${Math.round(v / 1_000)}k`;
  return formatMoney(v);
}

/** "Dec 14, 2026" for dates ("2026-12-14") and timestamps. */
export function formatDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "Mon, Dec 7", or "Today" / "Tomorrow" / "2 days ago". */
export function formatDue(iso: string | null, now = new Date()) {
  if (!iso) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff < 0 && diff >= -6) return `${-diff} day${diff === -1 ? '' : 's'} ago`;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatBytes(n: number | null | undefined) {
  if (n == null) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const TYPE_LABELS = { window: 'Windows', door: 'Doors', stairs: 'Stairs', glass: 'Glass' } as const;
