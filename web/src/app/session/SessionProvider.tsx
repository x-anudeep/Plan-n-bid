import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiClient } from '../api/client';
import { isApiError } from '../api/errors';
import { setDevUserId } from '../mock/devUser';
import { sessionFromCustomerMe, sessionFromStaffMe, type Session, type SessionStatus } from './types';

export type SessionContextValue = {
  status: SessionStatus;
  session: Session | null;
  error: string | null;
  /** Re-read `/me` (after sign-in, onboarding apply, or switching the dev user). */
  refresh: () => Promise<Session | null>;
  signOut: () => Promise<void>;
};

export const SessionContext = createContext<SessionContextValue | null>(null);

async function loadSession(): Promise<Session | null> {
  try {
    return sessionFromStaffMe(await apiClient.staff.get('/me', { redirectOn401: false }));
  } catch (e) {
    if (!isApiError(e) || e.status !== 401) throw e;
  }
  try {
    return sessionFromCustomerMe(await apiClient.customer.get('/me', { redirectOn401: false }));
  } catch (e) {
    if (isApiError(e) && e.status === 401) return null;
    throw e;
  }
}

type Props = {
  children: ReactNode;
  /** Tests: start from a known session instead of calling `/me`. */
  initial?: Session | null;
};

export function SessionProvider({ children, initial }: Props) {
  const [status, setStatus] = useState<SessionStatus>(initial === undefined ? 'loading' : initial ? 'signedIn' : 'signedOut');
  const [session, setSession] = useState<Session | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++seq.current;
    try {
      const s = await loadSession();
      if (id === seq.current) {
        setSession(s);
        setStatus(s ? 'signedIn' : 'signedOut');
        setError(null);
      }
      return s;
    } catch (e) {
      if (id === seq.current) {
        setStatus('error');
        setError(isApiError(e) ? e.message : 'Could not load your session.');
      }
      return null;
    }
  }, []);

  const signOut = useCallback(async () => {
    const portal = session?.portal === 'customer' ? 'customer' : 'staff';
    try {
      await apiClient[portal].post('/auth/logout', undefined, { redirectOn401: false });
    } catch {
      /* already signed out */
    }
    if (import.meta.env.DEV) setDevUserId(null);
    seq.current++;
    setSession(null);
    setStatus('signedOut');
  }, [session?.portal]);

  useEffect(() => {
    // Loading `/me` on mount; setState happens after the await, not synchronously.
    if (initial === undefined) void refresh();
  }, [initial, refresh]);

  const value = useMemo(() => ({ status, session, error, refresh, signOut }), [status, session, error, refresh, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
