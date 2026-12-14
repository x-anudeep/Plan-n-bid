import type { Profile, Role } from '../../lib/api';

export type SessionUser = { id: string; name: string; email: string };

/** The signed-in user: their Supabase profile plus a few derived fields. */
export type Session = {
  profile: Profile;
  user: SessionUser;
  role: Role;
  /** Effective permissions (admins hold every permission; see `can`). */
  permissions: string[];
  /** @deprecated Old dealer screens only; removed in Phase 7. */
  tenant: { id: string; name: string } | null;
  /** @deprecated Old dealer screens only; removed in Phase 7. */
  company: { id: string; name: string } | null;
};

export type SessionStatus = 'loading' | 'signedIn' | 'signedOut' | 'error';

export function sessionFromProfile(p: Profile): Session {
  return {
    profile: p,
    user: { id: p.id, name: p.full_name || p.email, email: p.email },
    role: p.role,
    permissions: p.status === 'approved' ? p.permissions : [],
    tenant: null,
    company: p.company_name ? { id: p.id, name: p.company_name } : null,
  };
}
