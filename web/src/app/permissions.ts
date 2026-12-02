/** Permission keys from the staff handoff (README §5.2). */
export const PERMISSIONS = [
  'projects.manage',
  'takeoff_estimate',
  'quotations.send',
  'bids_pos',
  'detailing_receiving',
  'prices.view',
  'team.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Default role → permissions (README §5.2). The server is the source of truth; this is for mocks and labels. */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, readonly Permission[]> = {
  admin: PERMISSIONS,
  pm: ['projects.manage', 'takeoff_estimate', 'quotations.send', 'prices.view'],
  estimator: ['takeoff_estimate', 'prices.view'],
  purchasing: ['bids_pos', 'prices.view'],
  detailer: ['detailing_receiving'],
  sales: ['quotations.send'],
  supplier: [],
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  pm: 'Project manager',
  estimator: 'Estimator',
  purchasing: 'Purchasing',
  detailer: 'Detailer',
  sales: 'Sales',
  supplier: 'Raw materials (supplier)',
};

/** Union of the default permissions of the given roles. */
export function permissionsForRoles(roles: readonly string[]): Permission[] {
  const set = new Set<Permission>();
  for (const r of roles) for (const p of DEFAULT_ROLE_PERMISSIONS[r] ?? []) set.add(p);
  return PERMISSIONS.filter((p) => set.has(p));
}
