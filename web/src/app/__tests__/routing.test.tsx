import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { Profile } from '../../lib/api';

vi.mock('../../lib/api', async (orig) => {
  const real = await orig<typeof import('../../lib/api')>();
  const never = () => new Promise<never>(() => {});
  return {
    ...real, getMyProfile: vi.fn(async () => null), onAuthChange: () => () => {},
    getProject: never, getBidRequest: never, listProjects: never, listBidRequests: never, listUsers: never, supplierProjects: never,
    listProposals: never, listRateCards: never, listProjectDocuments: never, listEmailOutbox: never,
  };
});
import { routes } from '../routes';
import { SessionProvider } from '../session/SessionProvider';
import { sessionFromProfile } from '../session/types';

const p = (over: Partial<Profile>): Profile => ({
  id: 'u', email: 'u@x.com', role: 'vendor', status: 'approved', permissions: ['proposal.create', 'bid_request.create', 'ratecard.manage'],
  full_name: 'U', company_name: null, phone: null, data: {}, onboarded: true, created_at: '', updated_at: '', ...over,
});
function go(path: string, profile: Profile | null) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<SessionProvider initial={profile ? sessionFromProfile(profile) : null}><RouterProvider router={router} /></SessionProvider>);
  return router;
}
const at = async (r: ReturnType<typeof go>, path: string) => waitFor(() => expect(r.state.location.pathname).toBe(path));

test('signed-out visitors go to sign-in, keeping where they were going', async () => {
  const r = go('/vendor/projects', null);
  await at(r, '/signin');
  expect(r.state.location.search).toContain('next=%2Fvendor%2Fprojects');
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
});

test('signed-in users skip the auth pages; each role is kept in its own area', async () => {
  await at(go('/signin', p({})), '/vendor/projects');
  await at(go('/admin/users', p({ role: 'supplier', permissions: ['bid.submit'] })), '/supplier/bids');
  await at(go('/vendor/rate-cards', p({ role: 'client', permissions: ['project.submit'] })), '/client/projects');
});

test('pending and suspended users only see /pending', async () => {
  await at(go('/vendor/projects', p({ status: 'pending' })), '/pending');
  await at(go('/client/projects', p({ role: 'client', status: 'suspended' })), '/pending');
});

test('a missing permission hides the page even inside the right role', async () => {
  await at(go('/vendor/rate-cards', p({ permissions: ['proposal.create'] })), '/vendor/projects');
});

test('email links resolve to each role’s own page', async () => {
  await at(go('/projects/p1', p({ role: 'client', permissions: ['project.submit'] })), '/client/projects/p1');
  await at(go('/projects/p1', p({})), '/vendor/projects/p1');
  await at(go('/bids/b1', p({})), '/vendor/bids/b1');
  await at(go('/bids/b1', p({ role: 'supplier', permissions: ['bid.submit'] })), '/supplier/bids/b1');
  await at(go('/projects/p1', p({ role: 'supplier', permissions: ['bid.submit'] })), '/supplier/bids');
  await at(go('/bids/b1', p({ status: 'pending' })), '/pending');
});
