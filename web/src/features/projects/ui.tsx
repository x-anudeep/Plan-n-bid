import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { isApiError } from '../../app/api/errors';
import { STAGE_LABELS, type Estimator, type Stage } from './api';
import '../../app/ui/ui.css';

// ---- formatting ---------------------------------------------------------------

const money0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export function formatMoney(v: number | null | undefined, estimate = false) {
  if (v == null) return '—';
  return `${estimate ? '~' : ''}${money0.format(v)}`;
}

export function formatCompactMoney(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (v >= 1_000) return `$${Math.round(v / 1_000)}k`;
  return money0.format(v);
}

/** "Mon, Dec 7", or "Today" / "Tomorrow" / "2 days ago". */
export function formatDue(iso: string | null, now = new Date()) {
  if (!iso) return '—';
  const d = new Date(iso);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff < 0 && diff >= -6) return `${-diff} day${diff === -1 ? '' : 's'} ago`;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function isOverdue(iso: string | null, stage: Stage) {
  return !!iso && new Date(iso).getTime() < Date.now() && !['awarded', 'lost', 'quotation_sent'].includes(stage);
}

export function errorMessage(e: unknown) {
  return isApiError(e) ? e.message : 'Something went wrong. Try again.';
}

// ---- small components ---------------------------------------------------------

export function StageTag({ stage }: { stage: Stage }) {
  return <span className={`stage stage--${stage}`}>{STAGE_LABELS[stage]}</span>;
}

export function Kpi({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: 'orange' | 'green' }) {
  return (
    <div className={`kpi${tone ? ` kpi--${tone}` : ''}`}>
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      {hint && <span className="kpi__hint">{hint}</span>}
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1 className="disp page-head__title">{title}</h1>
        {sub && <p className="muted page-head__sub">{sub}</p>}
      </div>
      {actions && <div className="page-head__actions">{actions}</div>}
    </header>
  );
}

export function ErrorBanner({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="banner banner--error" role="alert">
      <span>{error}</span>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** "Assign…" dropdown: each estimator with their open-project count. */
export function AssignSelect({
  estimators,
  value,
  onChange,
  disabled,
  label = 'Assign…',
  allowUnassign = false,
  id,
}: {
  estimators: Estimator[];
  value: string | null;
  onChange: (estimatorId: string | null) => void;
  disabled?: boolean;
  label?: string;
  allowUnassign?: boolean;
  id?: string;
}) {
  return (
    <select
      id={id}
      className="select assign-select"
      aria-label={label}
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="" disabled={!allowUnassign}>
        {allowUnassign && value ? 'Unassigned' : label}
      </option>
      {estimators.map((e) => (
        <option key={e.id} value={e.id}>
          {e.name} · {e.open_count} open
        </option>
      ))}
    </select>
  );
}

/** A transient message with an optional action (e.g. Undo). */
export type Toast = { text: string; action?: { label: string; run: () => void } };

export function useToast(timeoutMs = 8000) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback(
    (t: Toast) => {
      clearTimeout(timer.current);
      setToast(t);
      timer.current = setTimeout(() => setToast(null), timeoutMs);
    },
    [timeoutMs],
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  const view = toast ? (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          className="btn ghost toast__action"
          onClick={() => {
            setToast(null);
            toast.action!.run();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  ) : null;
  return { show, view, clear: () => setToast(null) };
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}
