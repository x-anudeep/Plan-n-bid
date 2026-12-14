import type { ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import type { NavItem } from './nav';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';
import './layout.css';

type Props = {
  user: { name: string; email: string };
  /** Shown next to the brand (the user's company). */
  companyName?: string;
  /** Shown under the name in the user menu (e.g. the role). */
  subtitle?: string;
  /** Navigation, already filtered for this user. */
  items: NavItem[];
  onSignOut: () => void;
  /** Slot for the dev-only mock user picker. */
  devTools?: ReactNode;
  children: ReactNode;
};

/** Signed-in frame: top bar with navigation and user menu. */
export function AppLayout({ user, companyName, subtitle, items, onSignOut, devTools, children }: Props) {
  return (
    <div className="frame">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="PLAN-N-BID home">
          <span className="brand__mark" aria-hidden />
          <span className="brand__word">PLAN-N-BID</span>
          {companyName && <span className="brand__tenant muted">{companyName}</span>}
        </Link>
        <nav className="mainnav" aria-label="Main">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => (isActive ? 'active' : undefined)}>
              {i.label}
            </NavLink>
          ))}
        </nav>
        <div className="topbar__right">
          {devTools}
          <ThemeToggle />
          <UserMenu name={user.name} email={user.email} subtitle={subtitle} onSignOut={onSignOut} />
        </div>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
