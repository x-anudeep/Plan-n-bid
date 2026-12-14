import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

type Props = {
  name: string;
  email: string;
  subtitle?: string;
  /** Approved users: link to /account/password. */
  passwordHref?: string;
  onSignOut: () => void;
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export function UserMenu({ name, email, subtitle, passwordHref, onSignOut }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="user-menu" ref={ref}>
      <button
        type="button"
        className="user-menu__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="avatar" aria-hidden>
          {initials(name || email)}
        </span>
        <span className="user-menu__name">{name || email}</span>
      </button>
      {open && (
        <div className="user-menu__pop" role="menu">
          <div className="user-menu__who">
            <strong>{name}</strong>
            <span className="muted">{email}</span>
            {subtitle && <span className="tag">{subtitle}</span>}
          </div>
          {passwordHref && (
            <Link role="menuitem" className="btn ghost" to={passwordHref} onClick={() => setOpen(false)}>
              Set / change password
            </Link>
          )}
          <button type="button" role="menuitem" className="btn ghost" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
