/** Dev-only: which seeded user is "signed in" (mock mode), or sent as `X-Dev-User-Id` (real dev backend). */
const KEY = 'pnb.devUserId';

export function getDevUserId(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setDevUserId(id: string | null) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}
