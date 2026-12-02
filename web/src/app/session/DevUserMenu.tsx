import { useNavigate } from 'react-router-dom';
import { isMockMode } from '../api/client';
import { getDevUserId, setDevUserId } from '../mock/devUser';
import { SEED_USERS, SEED_TENANTS } from '../mock/seed';
import { postLoginPath } from './redirects';
import { useSession } from './useSession';

/** Shown only in development or mock mode. Never in a production build without VITE_MOCK. */
export function devToolsEnabled() {
  return import.meta.env.DEV || isMockMode();
}

const tenantName = (id: string) => Object.values(SEED_TENANTS).find((t) => t.id === id)?.name ?? id;

/**
 * Dev-only: pick a seeded user. In mock mode this "signs in" as them; against the
 * dev backend it sends `X-Dev-User-Id` (Person A's stub auth, README §5.4).
 */
export function DevUserMenu({ compact = false }: { compact?: boolean }) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  if (!devToolsEnabled()) return null;

  async function pick(id: string) {
    setDevUserId(id || null);
    const s = await refresh();
    navigate(s ? postLoginPath(s) : '/signin', { replace: true });
  }

  return (
    <label className="dev-user" title="Dev only: act as a seeded user">
      <span className={compact ? 'vh' : 'tag orange'}>Dev user</span>
      <select className="select" value={getDevUserId() ?? ''} onChange={(e) => void pick(e.target.value)} aria-label="Dev user">
        <option value="">— signed out —</option>
        {SEED_USERS.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name} · {u.kind === 'staff' ? u.roles.join('+') : 'customer'}
            {u.kind === 'staff' && u.onboardingRequired ? ' (needs onboarding)' : ''} · {tenantName(u.tenantId)}
          </option>
        ))}
      </select>
    </label>
  );
}
