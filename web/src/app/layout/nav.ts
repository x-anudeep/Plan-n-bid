export type NavItem = { to: string; label: string; perm?: string };

/** Staff navigation. Items with `perm` are shown only to users holding it. */
export const STAFF_NAV: NavItem[] = [
  { to: '/home', label: 'Home' },
  { to: '/projects', label: 'Projects' },
  { to: '/my-projects', label: 'My projects' },
  { to: '/team', label: 'Team', perm: 'team.manage' },
];

export function visibleNav(items: NavItem[], permissions: readonly string[]): NavItem[] {
  return items.filter((i) => !i.perm || permissions.includes(i.perm));
}
