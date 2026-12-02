import type { ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { STAFF_NAV, visibleNav } from './nav';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';
import './layout.css';

type Props = {
  user: { name: string; email: string };
  tenantName?: string;
  roles: readonly string[];
  permissions: readonly string[];
  onSignOut: () => void;
  /** Slot for the dev-only mock user picker. */
  devTools?: ReactNode;
  children: ReactNode;
};

/** Signed-in staff frame: top bar with navigation and user menu. */
export function AppLayout({ user, tenantName, roles, permissions, onSignOut, devTools, children }: Props) {
  const items = visibleNav(STAFF_NAV, permissions);
  return (
    <div className="frame">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="PLAN-N-BID home">
          <span className="brand__mark" aria-hidden />
          <span className="brand__word">PLAN-N-BID</span>
          {tenantName && <span className="brand__tenant muted">{tenantName}</span>}
        </Link>
        <nav className="mainnav" aria-label="Main">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
              {i.label}
            </NavLink>
          ))}
        </nav>
        <div className="topbar__right">
          {devTools}
          <ThemeToggle />
          <UserMenu name={user.name} email={user.email} subtitle={roles.join(' · ')} onSignOut={onSignOut} />
        </div>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
