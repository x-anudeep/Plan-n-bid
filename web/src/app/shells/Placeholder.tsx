import type { ReactNode } from 'react';
import { isMockMode } from '../api/client';
import { DevUserMenu } from '../session/DevUserMenu';

type Props = {
  title: string;
  owner: 'A' | 'B';
  note?: string;
  children?: ReactNode;
  /** Show the dev user picker (sign-in placeholders), so mock mode can "sign in". */
  devSignIn?: boolean;
};

/** Temporary page until the real screen lands. */
export function Placeholder({ title, owner, note, children, devSignIn }: Props) {
  return (
    <section className="card" aria-labelledby="ph-title">
      <p className="tag">Placeholder · Person {owner}</p>
      <h1 id="ph-title" className="disp" style={{ fontSize: 32, margin: '12px 0 8px' }}>
        {title}
      </h1>
      {note && <p className="muted">{note}</p>}
      {children}
      {devSignIn && (
        <div style={{ marginTop: 20 }}>
          <p className="muted" style={{ fontSize: 13 }}>
            {isMockMode() ? 'Mock mode: pick a seeded user to sign in.' : 'Dev: act as a seeded user (X-Dev-User-Id).'}
          </p>
          <DevUserMenu />
        </div>
      )}
    </section>
  );
}
