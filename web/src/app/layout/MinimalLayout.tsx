import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ThemeToggle } from './ThemeToggle';
import './layout.css';

type Props = {
  /** Shown on the right, e.g. the customer's user menu in the portal. */
  right?: ReactNode;
  /** `narrow` centres a single card (auth pages); `wide` is the customer portal. */
  width?: 'narrow' | 'wide';
  children: ReactNode;
};

/** Minimal frame for the auth pages and the customer portal: brand, theme toggle, no staff nav. */
export function MinimalLayout({ right, width = 'narrow', children }: Props) {
  return (
    <div className="frame frame--minimal">
      <header className="topbar topbar--minimal">
        <Link to="/" className="brand" aria-label="PLAN-N-BID">
          <span className="brand__mark" aria-hidden />
          <span className="brand__word">PLAN-N-BID</span>
        </Link>
        <div className="topbar__right">
          {right}
          <ThemeToggle />
        </div>
      </header>
      <main className={width === 'narrow' ? 'page page--narrow' : 'page'}>{children}</main>
    </div>
  );
}
