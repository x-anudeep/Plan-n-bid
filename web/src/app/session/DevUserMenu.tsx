import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { postLoginPath } from './redirects';
import { useSession } from './useSession';

type MockApi = typeof import('../../lib/api.mock');

/** Mock mode only (`VITE_MOCK=1`): the in-memory backend is active. */
export function devToolsEnabled() {
  return import.meta.env.VITE_MOCK === '1';
}

/**
 * Mock mode: pick a seeded persona (signs in as them) or reset the mock data.
 * The mock module is loaded lazily, so real builds never run it.
 */
export function DevUserMenu() {
  const { refresh, user } = useSession();
  const navigate = useNavigate();
  const [mock, setMock] = useState<MockApi | null>(null);
  useEffect(() => {
    // Inline check so production builds drop the mock chunk entirely.
    if (import.meta.env.VITE_MOCK === '1') void import('../../lib/api.mock').then(setMock);
  }, []);
  if (!mock) return null;

  async function pick(id: string) {
    mock!.mockSignInAs(id || null);
    const s = await refresh();
    navigate(s ? postLoginPath(s) : '/signin', { replace: true });
  }

  return (
    <div className="dev-user" role="group" aria-label="Mock mode">
      <span className="tag orange">Mock · code {mock.MOCK_CODE}</span>
      <select className="select" value={user?.id ?? ''} onChange={(e) => void pick(e.target.value)} aria-label="Mock user">
        <option value="">— signed out —</option>
        {mock.mockPersonas().map((p) => (
          <option key={p.id} value={p.id}>
            {p.full_name || p.email} · {p.role}
            {p.status !== 'approved' ? ` (${p.status})` : ''}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn ghost"
        onClick={() => {
          mock.mockReset();
          void pick('');
        }}
      >
        Reset data
      </button>
    </div>
  );
}
