/**
 * buildTenantConfig(answers) → TenantConfig. A pure function: no database, no clock,
 * no randomness. Same answers → same output. Starts from README §5.2 defaults.
 */
import { JOBS, TRADE_KEYS, type Answers } from './questions.v1.js';

export const PERMISSIONS = [
  'projects.manage',
  'takeoff_estimate',
  'quotations.send',
  'bids_pos',
  'detailing_receiving',
  'prices.view',
  'team.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const DEFAULT_ROLES: { key: string; label: string; is_system: boolean; permissions: Permission[] }[] = [
  { key: 'admin', label: 'Admin', is_system: true, permissions: [...PERMISSIONS] },
  { key: 'pm', label: 'Project manager', is_system: false, permissions: ['projects.manage', 'takeoff_estimate', 'quotations.send', 'prices.view'] },
  { key: 'estimator', label: 'Estimator', is_system: false, permissions: ['takeoff_estimate', 'prices.view'] },
  { key: 'purchasing', label: 'Purchasing', is_system: false, permissions: ['bids_pos', 'prices.view'] },
  { key: 'detailer', label: 'Detailer', is_system: false, permissions: ['detailing_receiving'] },
  { key: 'sales', label: 'Sales', is_system: false, permissions: ['quotations.send'] },
  { key: 'supplier', label: 'Raw materials (supplier)', is_system: true, permissions: [] },
];

export const TRADE_LABELS: Record<string, string> = {
  stairs: 'Stairs',
  railings: 'Railings',
  windows: 'Windows',
  ladders: 'Ladders',
  misc_metals: 'Misc metals',
};

const BASE_SCOPE = ['Fabricate', 'Install', 'Delivery'];
const TRADE_SCOPE: Record<string, string[]> = {
  stairs: ['Engineering', 'Galvanizing', 'Paint'],
  railings: ['Engineering', 'Galvanizing', 'Paint', 'Glass infill'],
  windows: ['Glazing', 'Hardware'],
  ladders: ['Galvanizing', 'Safety cage'],
  misc_metals: ['Galvanizing', 'Paint'],
};

export const DEFAULT_SETTINGS = { quotation_validity_days: 30, upload_limit_mb: 50 };

export type RoleConfig = { key: string; label: string; is_system: boolean; enabled: boolean };
export type SeatConfig = { name: string | null; email: string | null; role_keys: string[] };
export type TradeConfig = { key: string; label: string; enabled: boolean };
export type CustomFieldConfig = { key: string; label: string; type: string; options: string[] | null; required: boolean };

export type TenantConfig = {
  tenant: { name: string | null; email_domain: string | null; sso_provider: 'microsoft' | 'google' | null; email_link_enabled: boolean };
  roles: RoleConfig[];
  permissions: Record<string, Permission[]>;
  trades: TradeConfig[];
  seats: SeatConfig[];
  settings: Record<string, unknown>;
  custom_fields: CustomFieldConfig[];
};

export function slug(s: string) {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50) || 'field'
  );
}

const ROLE_ORDER = DEFAULT_ROLES.map((r) => r.key);
const byRoleOrder = (a: string, b: string) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b);
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Seats: named people first (with their extra jobs), then unnamed seats to reach each job's head count. */
function buildSeats(a: Answers): SeatConfig[] {
  const people = a.people?.people ?? [];
  const extra = new Map((a.multi_role?.people ?? []).map((p) => [norm(p.name), p.roles]));
  const detailingOutside = a.detailing?.mode === 'outside';
  const allowed = (r: string) => r !== 'admin' && !(detailingOutside && r === 'detailer');

  const seats: SeatConfig[] = [];
  const seen = new Set<string>();
  for (const p of people) {
    const id = p.email ? `e:${p.email}` : `n:${norm(p.name)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const roles = new Set<string>([JOBS[p.job], ...(extra.get(norm(p.name)) ?? [])]);
    const role_keys = [...roles].filter(allowed).sort(byRoleOrder);
    if (role_keys.length) seats.push({ name: p.name.trim(), email: p.email ?? null, role_keys });
  }
  // A multi-role person who isn't in the people list still gets one seat.
  for (const [name, roles] of extra) {
    if (seats.some((s) => s.name && norm(s.name) === name)) continue;
    const original = a.multi_role!.people.find((p) => norm(p.name) === name)!.name.trim();
    const role_keys = [...new Set(roles)].filter(allowed).sort(byRoleOrder);
    if (role_keys.length) seats.push({ name: original, email: null, role_keys });
  }

  if (a.team_size) {
    for (const [job, role] of Object.entries(JOBS)) {
      if (!allowed(role)) continue;
      const wanted = a.team_size[job as keyof typeof JOBS] ?? 0;
      const have = seats.filter((s) => s.role_keys.includes(role)).length;
      for (let i = have; i < wanted; i++) seats.push({ name: null, email: null, role_keys: [role] });
    }
  }
  return seats;
}

export function buildTenantConfig(a: Answers): TenantConfig {
  const seats = buildSeats(a);
  const heldRoles = new Set(seats.flatMap((s) => s.role_keys));

  // Roles: admin always; supplier reserved (no logins yet); others enabled when the company has that job.
  const roles: RoleConfig[] = DEFAULT_ROLES.map((r) => {
    let enabled: boolean;
    if (r.key === 'admin') enabled = true;
    else if (r.key === 'supplier') enabled = false;
    else if (r.key === 'detailer' && a.detailing?.mode === 'outside') enabled = false;
    else if (r.key === 'detailer' && a.detailing?.mode === 'in_house') enabled = true;
    else if (a.team_size) {
      const job = Object.entries(JOBS).find(([, role]) => role === r.key)?.[0] as keyof typeof JOBS | undefined;
      enabled = (job ? a.team_size[job] > 0 : false) || heldRoles.has(r.key);
    } else enabled = true;
    return { key: r.key, label: r.label, is_system: r.is_system, enabled };
  });

  // Permissions: defaults, then answers.
  const permissions: Record<string, Permission[]> = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.key, [...r.permissions]]));
  if (a.quote_approver) {
    for (const key of Object.keys(permissions)) {
      if (key === 'admin') continue;
      permissions[key] = permissions[key]!.filter((p) => p !== 'quotations.send');
    }
    if (a.quote_approver.role !== 'admin') permissions[a.quote_approver.role]!.push('quotations.send');
  }
  permissions.admin = [...PERMISSIONS]; // admin always keeps every permission
  for (const k of Object.keys(permissions)) {
    permissions[k] = PERMISSIONS.filter((p) => permissions[k]!.includes(p));
  }

  // Trades
  const chosen = new Set<string>(a.trades?.keys ?? TRADE_KEYS);
  const trades: TradeConfig[] = TRADE_KEYS.map((k) => ({ key: k, label: TRADE_LABELS[k]!, enabled: chosen.has(k) }));
  for (const label of a.trades?.other ?? []) {
    const key = `other_${slug(label)}`;
    if (!trades.some((t) => t.key === key)) trades.push({ key, label: label.trim(), enabled: true });
  }

  // Settings
  const settings: Record<string, unknown> = {
    quotation_validity_days: a.policies?.quotation_validity_days ?? DEFAULT_SETTINGS.quotation_validity_days,
    upload_limit_mb: a.policies?.upload_limit_mb ?? DEFAULT_SETTINGS.upload_limit_mb,
    quote_approver_role: a.quote_approver?.role ?? null,
    po_approval_limit: a.po_approval?.limit ?? null,
    po_approver_role: a.po_approval?.role ?? null,
    customer_personas: a.customer_types?.types ?? null,
    restricted_projects: a.restricted
      ? {
          enabled: a.restricted.takes_restricted,
          allowed_roles: a.restricted.takes_restricted ? [...new Set(['admin', ...a.restricted.allowed_roles])].sort(byRoleOrder) : [],
        }
      : null,
    detailing: a.detailing?.mode ?? null,
    business_kind: a.business?.kind ?? null,
    manufacturing: a.business?.manufacturing ?? null,
    manufacturer_name: a.business?.manufacturing === 'outside' ? (a.business.manufacturer_name ?? null) : null,
    // Staff app always; customer portal on unless turned off; supplier portal reserved.
    portals: { staff: true, customer: a.portals?.customer ?? true, supplier: false },
    price_scope_options: Object.fromEntries(
      trades.filter((t) => t.enabled).map((t) => [t.key, [...BASE_SCOPE, ...(TRADE_SCOPE[t.key] ?? [])]]),
    ),
  };

  // Custom fields (keys from labels, de-duplicated)
  const custom_fields: CustomFieldConfig[] = [];
  for (const f of a.custom_fields?.fields ?? []) {
    let key = slug(f.label);
    for (let i = 2; custom_fields.some((c) => c.key === key); i++) key = `${slug(f.label)}_${i}`;
    custom_fields.push({ key, label: f.label.trim(), type: f.type, options: f.type === 'select' ? (f.options ?? []) : null, required: f.required ?? false });
  }

  return {
    tenant: {
      name: a.company?.name ?? null,
      email_domain: a.company?.email_domain ?? null,
      sso_provider: a.sign_in && a.sign_in.provider !== 'none' ? a.sign_in.provider : null,
      // Without SSO, the email link is the only way in, so it stays on.
      email_link_enabled: a.sign_in ? a.sign_in.email_link || a.sign_in.provider === 'none' : true,
    },
    roles,
    permissions,
    trades,
    seats,
    settings,
    custom_fields,
  };
}
