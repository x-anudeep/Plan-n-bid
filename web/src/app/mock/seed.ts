import { permissionsForRoles } from '../permissions';

/**
 * Seeded users for mock mode and the dev-only user picker.
 * Ids match db/seed/seed.sql, so the same picker drives the dev backend
 * through the `X-Dev-User-Id` header. Re-check against Person A's seed when PR #1 lands.
 */
export type SeedStaff = {
  kind: 'staff';
  id: string;
  name: string;
  email: string;
  roles: string[];
  tenantId: string;
  onboardingRequired?: boolean;
};
export type SeedCustomer = {
  kind: 'customer';
  id: string;
  name: string;
  email: string;
  persona: string;
  tenantId: string;
  companyId: string;
  companyName: string;
};
export type SeedUser = SeedStaff | SeedCustomer;

export const SEED_TENANTS = {
  usStair: { id: '00000000-0000-4000-a000-000000000001', name: 'U.S. Stair', slug: 'us-stair' },
  other: { id: '00000000-0000-4000-a000-000000000002', name: 'Second Tenant Co.', slug: 'second-tenant' },
  newco: { id: '00000000-0000-4000-a000-000000000003', name: 'NewCo Metals', slug: 'newco' },
} as const;

const T1 = SEED_TENANTS.usStair.id;
const T2 = SEED_TENANTS.other.id;
const T3 = SEED_TENANTS.newco.id;

export const SEED_USERS: SeedUser[] = [
  { kind: 'staff', id: '00000000-0000-4000-b000-000000000001', name: 'Alex Admin', email: 'admin@usstair.test', roles: ['admin'], tenantId: T1 },
  { kind: 'staff', id: '00000000-0000-4000-b000-000000000002', name: 'Nora New', email: 'owner@newco.test', roles: ['admin'], tenantId: T3, onboardingRequired: true },
  { kind: 'staff', id: '00000000-0000-4000-b000-000000000003', name: 'Priya PM', email: 'pm@usstair.test', roles: ['pm', 'estimator'], tenantId: T1 },
  { kind: 'staff', id: '00000000-0000-4000-b000-000000000004', name: 'Evan Estimator', email: 'evan@usstair.test', roles: ['estimator'], tenantId: T1 },
  { kind: 'staff', id: '00000000-0000-4000-b000-000000000005', name: 'Erin Estimator', email: 'erin@usstair.test', roles: ['estimator'], tenantId: T1 },
  { kind: 'staff', id: '00000000-0000-4000-b000-000000000006', name: 'Paul Purchasing', email: 'paul@usstair.test', roles: ['purchasing'], tenantId: T1 },
  { kind: 'staff', id: '00000000-0000-4000-b000-000000000007', name: 'Olga Other', email: 'admin@second.test', roles: ['admin'], tenantId: T2 },
  {
    kind: 'customer',
    id: '00000000-0000-4000-c000-000000000001',
    name: 'Casey Customer',
    email: 'casey@buildco.test',
    persona: 'gc',
    tenantId: T1,
    companyId: '00000000-0000-4000-d000-000000000001',
    companyName: 'BuildCo General Contractors',
  },
];

export function findSeedUser(id: string | null | undefined): SeedUser | undefined {
  return id ? SEED_USERS.find((u) => u.id === id) : undefined;
}

function tenantById(id: string) {
  return Object.values(SEED_TENANTS).find((t) => t.id === id)!;
}

/** `GET /api/staff/v1/me` for a seeded staff user (handoff shape + roles, portal, onboarding_required). */
export function staffMe(u: SeedStaff) {
  return {
    user: { id: u.id, name: u.name, email: u.email },
    tenant: tenantById(u.tenantId),
    roles: u.roles,
    permissions: permissionsForRoles(u.roles),
    portal: u.roles.includes('admin') ? 'admin' : 'staff',
    onboarding_required: Boolean(u.onboardingRequired),
  };
}

/** `GET /api/customer/v1/me` for a seeded customer (handoff shape + portal). */
export function customerMe(u: SeedCustomer) {
  return {
    user: { id: u.id, name: u.name, email: u.email, persona: u.persona },
    company: { id: u.companyId, name: u.companyName },
    tenant: tenantById(u.tenantId),
    portal: 'customer',
  };
}
