import { useCallback, useEffect, useRef, useState, type DependencyList, type ReactNode } from 'react';
import { toApiError } from '../../lib/api';
import './ui.css';

export function errorMessage(e: unknown) {
  return toApiError(e).message;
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

export function PageHeader({ title, kicker, sub, actions }: { title: string; kicker?: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        {kicker && <div className="kicker">{kicker}</div>}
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

/** A transient message with an optional action (e.g. Undo). */
export type Toast = { text: string; action?: { label: string; run: () => void } };

/** `show({text})`; render `view` once somewhere on the page. */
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
  const hide = useCallback(() => setToast(null), []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const view = toast ? (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          className="btn ghost toast__action"
          onClick={() => {
            toast.action!.run();
            setToast(null);
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  ) : null;
  return { toast, show, hide, view };
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Loads once per `deps`; `reload()` refetches and keeps the old data on screen meanwhile. */
export function useLoad<T>(load: () => Promise<T>, deps: DependencyList) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  // The caller lists what `load` depends on, like useEffect.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    const id = ++seq.current;
    try {
      const d = await run();
      if (id === seq.current) {
        setData(d);
        setError(null);
      }
      return d;
    } catch (e) {
      if (id === seq.current) setError(errorMessage(e));
      return null;
    }
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload, setData };
}

/** "Loading…", or the error with a retry button, until the data is there. */
export function Loading({ error, onRetry, what = 'Loading…' }: { error: string | null; onRetry: () => void; what?: string }) {
  return error ? (
    <ErrorBanner error={error} onRetry={onRetry} />
  ) : (
    <p className="muted" role="status">
      {what}
    </p>
  );
}

/** Inline "Are you sure?" bar (Team page pattern), shown instead of a modal. */
export function ConfirmBar({ text, label, busy, onConfirm, onCancel }: { text: ReactNode; label: string; busy?: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="banner banner--warn" role="alertdialog">
      <span>{text}</span>
      <span className="row-actions">
        <button type="button" className="btn" disabled={busy} onClick={onConfirm}>
          {label}
        </button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </div>
  );
}
