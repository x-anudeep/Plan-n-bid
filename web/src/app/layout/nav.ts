import type { Role } from '../../lib/api';

/** `end`: active only on the exact path (not its children). */
export type NavItem = { to: string; label: string; perm?: string; end?: boolean };

export const CLIENT_NAV: NavItem[] = [
  { to: '/client/projects', label: 'My quotations', end: true },
  { to: '/client/projects/new', label: 'New request', perm: 'project.submit' },
];
export const VENDOR_NAV: NavItem[] = [
  { to: '/vendor/projects', label: 'Projects' },
  { to: '/vendor/customers', label: 'Customers', perm: 'proposal.create' },
  { to: '/vendor/bids', label: 'Bid requests', perm: 'bid_request.create' },
  { to: '/vendor/rate-cards', label: 'Rate cards', perm: 'ratecard.manage' },
  { to: '/vendor/team', label: 'Team', perm: 'team.manage' },
];
export const SUPPLIER_NAV: NavItem[] = [{ to: '/supplier/bids', label: 'Bid requests' }];
export const ADMIN_NAV: NavItem[] = [
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/companies', label: 'Companies' },
  { to: '/admin/emails', label: 'Emails' },
];

export const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  admin: ADMIN_NAV,
  client: CLIENT_NAV,
  vendor: VENDOR_NAV,
  supplier: SUPPLIER_NAV,
};

/** Items with `perm` are shown only to users holding it (hiding only; the database is the guard). */
export function visibleNav(items: NavItem[], can: (perm: string) => boolean): NavItem[] {
  return items.filter((i) => !i.perm || can(i.perm));
}
