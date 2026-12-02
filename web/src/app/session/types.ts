export type PortalKind = 'admin' | 'staff' | 'customer';

export type SessionUser = { id: string; name: string; email: string; persona?: string };
export type SessionTenant = { id: string; name: string; slug?: string };

export type Session = {
  portal: PortalKind;
  user: SessionUser;
  roles: string[];
  permissions: string[];
  tenant: SessionTenant | null;
  /** Customer portal only. */
  company?: { id: string; name: string } | null;
  onboardingRequired: boolean;
};

export type SessionStatus = 'loading' | 'signedIn' | 'signedOut' | 'error';

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function toUser(v: unknown): SessionUser {
  const u = obj(v) ?? {};
  return {
    id: str(u.id),
    name: str(u.name) || str(u.full_name),
    email: str(u.email),
    ...(typeof u.persona === 'string' ? { persona: u.persona } : {}),
  };
}

function toTenant(v: unknown): SessionTenant | null {
  const t = obj(v);
  return t ? { id: str(t.id), name: str(t.name), ...(t.slug ? { slug: str(t.slug) } : {}) } : null;
}

/** Normalise `GET /api/staff/v1/me` (handoff shape + roles, portal, onboarding_required). */
export function sessionFromStaffMe(raw: unknown): Session {
  const r = obj(raw) ?? {};
  const roles = strArr(r.roles ?? obj(r.user)?.roles);
  return {
    portal: r.portal === 'admin' || (r.portal !== 'staff' && roles.includes('admin')) ? 'admin' : 'staff',
    user: toUser(r.user ?? r),
    roles,
    permissions: strArr(r.permissions ?? obj(r.user)?.permissions),
    tenant: toTenant(r.tenant ?? r.workspace),
    onboardingRequired: Boolean(r.onboarding_required ?? r.onboardingRequired),
  };
}

/** Normalise `GET /api/customer/v1/me` (customer handoff shape + portal). */
export function sessionFromCustomerMe(raw: unknown): Session {
  const r = obj(raw) ?? {};
  const company = obj(r.company ?? r.customer_company);
  return {
    portal: 'customer',
    user: toUser(r.user ?? r.customer ?? r),
    roles: [],
    permissions: [],
    tenant: toTenant(r.tenant),
    company: company ? { id: str(company.id), name: str(company.name) } : null,
    onboardingRequired: false,
  };
}
