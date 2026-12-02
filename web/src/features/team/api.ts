import { apiClient } from '../../app/api/client';

export type PersonStatus = 'active' | 'invited' | 'deactivated';

export type Person = {
  kind: 'user' | 'invite';
  id: string;
  name: string;
  email: string;
  role: string | null;
  roles: string[];
  sign_in_method: 'sso' | 'email_link' | string;
  status: PersonStatus;
  last_sign_in_at: string | null;
  invited_at?: string;
  expires_at?: string;
  expired?: boolean;
  invited_by?: string | null;
};

export type TeamSettings = {
  sso_provider: 'microsoft' | 'google' | null;
  email_domain: string | null;
  email_link_enabled: boolean;
  session_office_days: number;
  session_tablet_idle_min: number;
  po_approval_limit: number | null;
  quotation_valid_days: number;
};

export type RoleMatrix = Record<string, string[]>;

const s = apiClient.staff;
export const teamApi = {
  people: () => s.get<Person[]>('/team/users'),
  invite: (emails: string[], roles: string[]) => s.post<Person[]>('/team/invites', { emails, roles }),
  resend: (inviteId: string) => s.post<void>(`/team/invites/${inviteId}/resend`),
  cancel: (inviteId: string) => s.delete<void>(`/team/invites/${inviteId}`),
  setRoles: (userId: string, roles: string[]) => s.patch<Person>(`/team/users/${userId}`, { roles }),
  deactivate: (userId: string) => s.post<Person>(`/team/users/${userId}/deactivate`),
  reactivate: (userId: string) => s.post<Person>(`/team/users/${userId}/reactivate`),
  roles: () => s.get<RoleMatrix>('/team/roles'),
  setPermissions: (role: string, permissions: string[]) => s.put<{ role: string; permissions: string[] }>(`/team/roles/${role}/permissions`, permissions),
  settings: () => s.get<TeamSettings>('/team/settings'),
  patchSettings: (patch: Partial<TeamSettings>) => s.patch<TeamSettings>('/team/settings', patch),
};

/** Rows of the "What each role can do" table (handoff wording). */
export const PERMISSION_ROWS: { key: string; label: string }[] = [
  { key: 'projects.manage', label: 'Create and assign projects' },
  { key: 'takeoff_estimate', label: 'Takeoff and estimate' },
  { key: 'quotations.send', label: 'Send quotations' },
  { key: 'bids_pos', label: 'Bids and purchase orders' },
  { key: 'detailing_receiving', label: 'Detailing and receiving' },
  { key: 'prices.view', label: 'See prices and margins' },
  { key: 'team.manage', label: 'Invite people, change roles' },
];

export const ROLE_ORDER = ['admin', 'pm', 'estimator', 'purchasing', 'detailer', 'sales'];
export const ROLE_SHORT: Record<string, string> = { admin: 'Admin', pm: 'PM', estimator: 'Est.', purchasing: 'Purch.', detailer: 'Detail.', sales: 'Sales' };
export const ROLE_NAME: Record<string, string> = {
  admin: 'Admin',
  pm: 'Project manager',
  estimator: 'Estimator',
  purchasing: 'Purchasing',
  detailer: 'Detailer',
  sales: 'Sales',
};
export const roleName = (k: string) => ROLE_NAME[k] ?? k;
export const sortRoles = (keys: string[]) =>
  [...keys].sort((a, b) => (ROLE_ORDER.indexOf(a) + 1 || 99) - (ROLE_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
