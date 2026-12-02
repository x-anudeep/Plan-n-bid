import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { apiClient, configureApiClient } from '../api/client';
import { setDevUserId } from '../mock/devUser';
import { hasSampleData, registerMock, sampleData, setMockLatency } from '../mock/mockServer';
import { SEED_USERS } from '../mock/seed';
import { SessionProvider } from '../session/SessionProvider';
import { useSession } from '../session/useSession';

const admin = SEED_USERS.find((u) => u.kind === 'staff' && u.roles.includes('admin'))!;
const estimator = SEED_USERS.find((u) => u.kind === 'staff' && u.roles.join() === 'estimator')!;
const customer = SEED_USERS.find((u) => u.kind === 'customer')!;

describe('mock mode (VITE_MOCK=1)', () => {
  const fetchSpy = vi.fn();

  beforeEach(() => {
    configureApiClient({ mock: true, fetch: fetchSpy as unknown as typeof fetch, onUnauthorized: vi.fn() });
    setMockLatency(0);
    setDevUserId(null);
  });

  it('loads handoff sample-data.json when the handoff is in the repo', () => {
    for (const portal of ['staff', 'customer'] as const) {
      const file = resolve(__dirname, `../../../../handoff/${portal}/docs/sample-data.json`);
      expect(hasSampleData(portal)).toBe(existsSync(file));
    }
  });

  it('answers GET from sample data by path name', async () => {
    sampleData.staff.customers = [{ id: 'c1', name: 'BuildCo' }];
    await expect(apiClient.staff.get('/customers')).resolves.toEqual([{ id: 'c1', name: 'BuildCo' }]);
    delete sampleData.staff.customers;
  });

  it('feature handlers can be registered and get path params', async () => {
    registerMock('staff', 'GET', '/things/:id', ({ params }) => ({ body: { id: params.id } }));
    await expect(apiClient.staff.get('/things/42')).resolves.toEqual({ id: '42' });
  });

  it('unknown routes return a typed 404', async () => {
    await expect(apiClient.staff.get('/nope')).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('never calls the network', async () => {
    await apiClient.staff.get('/me', { redirectOn401: false }).catch(() => undefined);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('GET /me is 401 until a dev user is picked', async () => {
    await expect(apiClient.staff.get('/me', { redirectOn401: false })).rejects.toMatchObject({ status: 401 });
    setDevUserId(admin.id);
    const me = await apiClient.staff.get<Record<string, unknown>>('/me');
    expect(me).toMatchObject({ portal: 'admin', onboarding_required: false, roles: ['admin'] });
    expect((me.permissions as string[]).sort()).toContain('team.manage');
  });

  it('useSession loads a seeded estimator from /me', async () => {
    setDevUserId(estimator.id);
    function Probe() {
      const s = useSession();
      return <p>{s.status === 'signedIn' ? `${s.user?.name}|${s.portal}|${s.permissions.join(',')}` : s.status}</p>;
    }
    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    );
    expect(await screen.findByText(`${estimator.name}|staff|takeoff_estimate,prices.view`)).toBeInTheDocument();
  });

  it('useSession falls back to the customer /me', async () => {
    setDevUserId(customer.id);
    function Probe() {
      const s = useSession();
      return <p>{s.status === 'signedIn' ? `${s.portal}|${s.company?.name}` : s.status}</p>;
    }
    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    );
    await waitFor(() => expect(screen.getByText(/^customer\|/)).toBeInTheDocument());
  });

  it('signOut clears the dev user', async () => {
    setDevUserId(admin.id);
    let api: ReturnType<typeof useSession> | null = null;
    function Probe() {
      api = useSession();
      return <p>{api.status}</p>;
    }
    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    );
    await screen.findByText('signedIn');
    await api!.signOut();
    expect(await screen.findByText('signedOut')).toBeInTheDocument();
    await expect(apiClient.staff.get('/me', { redirectOn401: false })).rejects.toMatchObject({ status: 401 });
  });
});
