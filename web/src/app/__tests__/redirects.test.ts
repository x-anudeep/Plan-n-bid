import type { Profile } from '../../lib/api';
import { homePathFor, postLoginPath, safeNext } from '../session/redirects';
import { sessionFromProfile } from '../session/types';

const p = (over: Partial<Profile>): Profile => ({
  id: 'u', email: 'u@x.com', role: 'vendor', status: 'approved', permissions: ['proposal.create'], full_name: 'U', company_name: null,
  phone: null, data: {}, onboarded: true, created_at: '', updated_at: '', ...over,
});

test('home is per role; anyone not approved goes to /pending', () => {
  expect(homePathFor(sessionFromProfile(p({ role: 'admin' })))).toBe('/admin/users');
  expect(homePathFor(sessionFromProfile(p({ role: 'client' })))).toBe('/client/projects');
  expect(homePathFor(sessionFromProfile(p({ role: 'vendor' })))).toBe('/vendor/projects');
  expect(homePathFor(sessionFromProfile(p({ role: 'supplier' })))).toBe('/supplier/bids');
  expect(homePathFor(sessionFromProfile(p({ status: 'pending' })))).toBe('/pending');
  expect(homePathFor(sessionFromProfile(p({ status: 'suspended' })))).toBe('/pending');
});

test('safeNext only allows same-origin paths', () => {
  expect(safeNext('/vendor/bids')).toBe('/vendor/bids');
  expect(safeNext('//evil.com')).toBeNull();
  expect(safeNext('/\\evil.com')).toBeNull();
  expect(safeNext('https://evil.com')).toBeNull();
  expect(safeNext(null)).toBeNull();
});

test('postLoginPath keeps next only inside the user’s area or an email link', () => {
  const v = sessionFromProfile(p({}));
  expect(postLoginPath(v, '/vendor/bids/1?x=1')).toBe('/vendor/bids/1?x=1');
  expect(postLoginPath(v, '/projects/abc')).toBe('/projects/abc');
  expect(postLoginPath(v, '/bids/abc')).toBe('/bids/abc');
  expect(postLoginPath(v, '/admin/users')).toBe('/vendor/projects');
  expect(postLoginPath(v, '/client/projects')).toBe('/vendor/projects');
  expect(postLoginPath(v, '/signin')).toBe('/vendor/projects');
  expect(postLoginPath(v, '/reset-password')).toBe('/vendor/projects');
  expect(postLoginPath(v, '/account/password')).toBe('/account/password');
  expect(postLoginPath(sessionFromProfile(p({ status: 'pending' })), '/vendor/bids')).toBe('/pending');
});
