import { useEffect, useState, type ReactNode } from 'react';
import { isMockMode } from '../../app/api/client';
import { isApiError } from '../../app/api/errors';
import { devToolsEnabled } from '../../app/session/DevUserMenu';

export function errorText(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (isApiError(e)) return e.message;
  return fallback;
}

/** Microsoft four-square mark, as in the handoff. */
export function MicrosoftMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <rect x="0" y="0" width="8.5" height="8.5" fill="#F25022" />
      <rect x="9.5" y="0" width="8.5" height="8.5" fill="#7FBA00" />
      <rect x="0" y="9.5" width="8.5" height="8.5" fill="#00A4EF" />
      <rect x="9.5" y="9.5" width="8.5" height="8.5" fill="#FFB900" />
    </svg>
  );
}

/** Dev/mock-only helper box (never in a production build without VITE_MOCK). */
export function DevOnly({ children }: { children: ReactNode }) {
  if (!devToolsEnabled() || !isMockMode()) return null;
  return <div className="au-dev">{children}</div>;
}

export function initials(name: string | null | undefined): string {
  return (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** The fabricator's public info for customer pages ("U.S. Stair", portal on/off); null until loaded. */
export function useFabricator(load: () => Promise<{ name: string; customer_portal?: boolean }>) {
  const [info, setInfo] = useState<{ name: string; customer_portal?: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    load()
      .then((t) => live && setInfo(t))
      .catch(() => live && setInfo(null));
    return () => {
      live = false;
    };
  }, [load]);
  return info;
}
