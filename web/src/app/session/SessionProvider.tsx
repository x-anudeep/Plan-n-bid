import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getMyProfile, onAuthChange, signOut as apiSignOut, toApiError } from '../../lib/api';
import { sessionFromProfile, type Session, type SessionStatus } from './types';

export type SessionContextValue = {
  status: SessionStatus;
  session: Session | null;
  error: string | null;
  /** Re-read the profile (after sign-in, onboarding or an admin change). */
  refresh: () => Promise<Session | null>;
  signOut: () => Promise<void>;
};

export const SessionContext = createContext<SessionContextValue | null>(null);

async function loadSession(): Promise<Session | null> {
  const profile = await getMyProfile();
  return profile ? sessionFromProfile(profile) : null;
}

type Props = {
  children: ReactNode;
  /** Tests: start from a known session and skip Supabase. */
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
        setError(toApiError(e).message);
      }
      return null;
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await apiSignOut();
    } catch {
      /* already signed out */
    }
    seq.current++;
    setSession(null);
    setStatus('signedOut');
  }, []);

  useEffect(() => {
    if (initial !== undefined) return;
    void refresh();
    // Sign-in in another tab, token expiry, sign-out. Supabase advises not to await
    // other Supabase calls inside this callback, so the reload is deferred.
    let last: boolean | null = null;
    return onAuthChange((signedIn) => {
      if (signedIn === last) return;
      last = signedIn;
      setTimeout(() => void refresh(), 0);
    });
  }, [initial, refresh]);

  const value = useMemo(() => ({ status, session, error, refresh, signOut }), [status, session, error, refresh, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
