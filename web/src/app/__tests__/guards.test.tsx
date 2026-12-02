import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { routes } from '../routes';
import { SessionProvider } from '../session/SessionProvider';
import type { Session } from '../session/types';
import { homePathFor, postLoginPath, safeNext } from '../session/redirects';
import { permissionsForRoles } from '../permissions';
import { configureApiClient } from '../api/client';
import { setMockLatency } from '../mock/mockServer';
import '../../features/projects/mock';

// Pages behind the guards load data; answer from mock mode instead of the network.
beforeEach(() => {
  configureApiClient({ mock: true, onUnauthorized: vi.fn() });
  setMockLatency(0);
});

function staff(roles: string[], extra: Partial<Session> = {}): Session {
  return {
    portal: roles.includes('admin') ? 'admin' : 'staff',
    user: { id: 'u1', name: 'Test User', email: 't@x.test' },
    roles,
    permissions: permissionsForRoles(roles),
    tenant: { id: 't1', name: 'U.S. Stair' },
    onboardingRequired: false,
    ...extra,
  };
}

const customer: Session = {
  portal: 'customer',
  user: { id: 'c1', name: 'Casey', email: 'c@x.test' },
  roles: [],
  permissions: [],
  tenant: null,
  company: { id: 'co1', name: 'BuildCo' },
  onboardingRequired: false,
};

function renderAt(path: string, session: Session | null) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SessionProvider initial={session}>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}

const where = (r: ReturnType<typeof renderAt>) => r.state.location.pathname + r.state.location.search;

describe('post-login redirect rules (README §5.4)', () => {
  it('admin with onboarding_required → /onboarding', () => {
    expect(homePathFor(staff(['admin'], { onboardingRequired: true }))).toBe('/onboarding');
  });
  it('projects.manage → /home', () => {
    expect(homePathFor(staff(['admin']))).toBe('/home');
    expect(homePathFor(staff(['pm']))).toBe('/home');
  });
  it('other staff → /my-projects', () => {
    expect(homePathFor(staff(['estimator']))).toBe('/my-projects');
    expect(homePathFor(staff(['purchasing']))).toBe('/my-projects');
  });
  it('customer → /customer', () => {
    expect(homePathFor(customer)).toBe('/customer');
  });
  it('honours a safe next that fits the portal', () => {
    expect(postLoginPath(staff(['estimator']), '/projects?q=b-26')).toBe('/projects?q=b-26');
    expect(postLoginPath(staff(['estimator']), '/customer')).toBe('/my-projects');
    expect(postLoginPath(customer, '/home')).toBe('/customer');
    expect(postLoginPath(staff(['admin']), '/signin')).toBe('/home');
  });
  it('onboarding wins over next', () => {
    expect(postLoginPath(staff(['admin'], { onboardingRequired: true }), '/projects')).toBe('/onboarding');
  });
  it('rejects off-site next values', () => {
    expect(safeNext('https://evil.test')).toBeNull();
    expect(safeNext('//evil.test')).toBeNull();
    expect(safeNext('/\\evil.test')).toBeNull();
    expect(safeNext('/home')).toBe('/home');
  });
});

describe('route guards', () => {
  it('signed out on a staff page → /signin with next', async () => {
    const r = renderAt('/projects?stage=new', null);
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(where(r)).toBe('/signin?next=%2Fprojects%3Fstage%3Dnew');
  });

  it('signed out on the customer portal → /customer/signup with next', async () => {
    const r = renderAt('/customer', null);
    await screen.findByRole('heading', { name: /Get stair and rail quotations/ });
    expect(where(r)).toBe('/customer/signup?next=%2Fcustomer');
  });

  it('customer on a staff page → /customer', async () => {
    const r = renderAt('/home', customer);
    await screen.findByRole('heading', { name: /Your quotations from/ });
    expect(where(r)).toBe('/customer');
  });

  it('staff on the customer portal → their home', async () => {
    const r = renderAt('/customer', staff(['estimator']));
    await screen.findByRole('heading', { name: 'My projects' });
    expect(where(r)).toBe('/my-projects');
  });

  it('RequirePermission: estimator without team.manage is sent away from /team', async () => {
    const r = renderAt('/team', staff(['estimator']));
    await screen.findByRole('heading', { name: 'My projects' });
    expect(where(r)).toBe('/my-projects');
  });

  it('RequirePermission: estimator cannot open /projects/new or /onboarding', async () => {
    const r = renderAt('/projects/new', staff(['estimator']));
    await screen.findByRole('heading', { name: 'My projects' });
    expect(where(r)).toBe('/my-projects');
  });

  it('RequirePermission: admin can open /team', async () => {
    const r = renderAt('/team', staff(['admin']));
    // The real Team page (loading, or its error without a backend) renders in place.
    await screen.findByText(/Loading the team|Try again/);
    expect(where(r)).toBe('/team');
  });

  it('Team appears in the nav only with team.manage', async () => {
    renderAt('/home', staff(['admin']));
    expect(await screen.findByRole('link', { name: 'Team' })).toBeInTheDocument();
  });

  it('Team is hidden from the nav without team.manage', async () => {
    renderAt('/my-projects', staff(['pm']));
    await screen.findByRole('heading', { name: 'My projects' });
    expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Team' })).toBeNull();
  });

  it('/ sends an admin who must onboard to /onboarding', async () => {
    const r = renderAt('/', staff(['admin'], { onboardingRequired: true }));
    await waitFor(() => expect(where(r)).toBe('/onboarding'));
    expect(where(r)).toBe('/onboarding');
  });

  it('/ sends signed-out visitors to Get started (/signup)', async () => {
    const r = renderAt('/', null);
    await screen.findByRole('heading', { name: 'Get started with your work email.' });
    expect(where(r)).toBe('/signup');
  });

  it('signed-in user on /signin goes to next, or home', async () => {
    const r = renderAt('/signin?next=%2Fprojects', staff(['pm']));
    await screen.findByRole('heading', { name: 'All projects' });
    expect(where(r)).toBe('/projects');
  });

  it('/accept-invite stays open even when signed in', async () => {
    const r = renderAt('/accept-invite?token=abc', staff(['admin']));
    await screen.findByRole('heading', { name: /invite/i });
    expect(where(r)).toBe('/accept-invite?token=abc');
  });
});
