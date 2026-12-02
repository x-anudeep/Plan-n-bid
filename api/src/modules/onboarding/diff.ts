/** Pure diff between the tenant's current setup and a generated TenantConfig. */
import { PERMISSIONS, type CustomFieldConfig, type SeatConfig, type TenantConfig, type TradeConfig } from './config.js';

export type CurrentSeat = SeatConfig & { id: string; status: 'planned' | 'invited' | 'skipped'; invite_id: string | null };

export type CurrentConfig = {
  tenant: TenantConfig['tenant'];
  roles: { key: string; label: string; is_system: boolean; enabled: boolean }[];
  permissions: Record<string, string[]>;
  trades: TradeConfig[];
  seats: CurrentSeat[];
  settings: Record<string, unknown>;
  custom_fields: CustomFieldConfig[];
  applied_before: boolean;
};

export type ConfigDiff = {
  first_apply: boolean;
  tenant: { field: string; from: unknown; to: unknown }[];
  roles: { added: string[]; enabled: string[]; disabled: string[]; kept_in_use: { key: string; users: number }[] };
  permissions: { granted: { role: string; permission: string }[]; revoked: { role: string; permission: string }[] };
  seats: { new: SeatConfig[]; unchanged: SeatConfig[]; removed: CurrentSeat[]; existing_users: SeatConfig[] };
  trades: { added: string[]; enabled: string[]; disabled: string[] };
  settings: { key: string; from: unknown; to: unknown }[];
  custom_fields: { added: string[]; changed: string[] };
  has_changes: boolean;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Roles held by people are never switched off by onboarding (it never takes access away). */
export function keepRolesInUse(config: TenantConfig, rolesInUse: Record<string, number>) {
  const kept: { key: string; users: number }[] = [];
  const roles = config.roles.map((r) => {
    const users = rolesInUse[r.key] ?? 0;
    if (!r.enabled && users > 0 && r.key !== 'supplier') {
      kept.push({ key: r.key, users });
      return { ...r, enabled: true };
    }
    return r;
  });
  return { config: { ...config, roles }, kept };
}

/** Seat identity: email, else name + roles, else roles (unnamed seats match by count). */
const seatKey = (s: SeatConfig) =>
  s.email ? `e:${s.email.toLowerCase()}` : s.name ? `n:${s.name.trim().toLowerCase()}|${s.role_keys.join(',')}` : `r:${s.role_keys.join(',')}`;

export function diffSeats(next: SeatConfig[], current: CurrentSeat[], existingUserEmails: Set<string>) {
  const pool = new Map<string, CurrentSeat[]>();
  for (const s of current.filter((c) => c.status !== 'skipped')) {
    const k = seatKey(s);
    pool.set(k, [...(pool.get(k) ?? []), s]);
  }
  const out: ConfigDiff['seats'] = { new: [], unchanged: [], removed: [], existing_users: [] };
  for (const s of next) {
    if (s.email && existingUserEmails.has(s.email.toLowerCase())) {
      out.existing_users.push(s);
      continue;
    }
    const match = pool.get(seatKey(s))?.shift();
    if (match) out.unchanged.push(s);
    else out.new.push(s);
  }
  // Leftover planned seats are no longer wanted; seats with a sent invite are left alone.
  for (const left of pool.values()) out.removed.push(...left.filter((s) => s.status === 'planned' && !s.invite_id));
  return out;
}

export function diffConfig(
  current: CurrentConfig,
  next: TenantConfig,
  kept: { key: string; users: number }[],
  existingUserEmails: Set<string>,
): ConfigDiff {
  const tenant = (Object.keys(next.tenant) as (keyof TenantConfig['tenant'])[])
    .filter((f) => next.tenant[f] !== null && !same(current.tenant[f], next.tenant[f]))
    .map((f) => ({ field: f, from: current.tenant[f], to: next.tenant[f] }));

  const curRoles = new Map(current.roles.map((r) => [r.key, r]));
  const roles: ConfigDiff['roles'] = { added: [], enabled: [], disabled: [], kept_in_use: kept };
  for (const r of next.roles) {
    const c = curRoles.get(r.key);
    if (!c) roles.added.push(r.key);
    else if (!c.enabled && r.enabled) roles.enabled.push(r.key);
    else if (c.enabled && !r.enabled) roles.disabled.push(r.key);
  }

  const permissions: ConfigDiff['permissions'] = { granted: [], revoked: [] };
  for (const [role, perms] of Object.entries(next.permissions)) {
    const cur = new Set(current.permissions[role] ?? []);
    for (const p of PERMISSIONS) {
      if (perms.includes(p) && !cur.has(p)) permissions.granted.push({ role, permission: p });
      if (!perms.includes(p) && cur.has(p)) permissions.revoked.push({ role, permission: p });
    }
  }

  const curTrades = new Map(current.trades.map((t) => [t.key, t]));
  const trades: ConfigDiff['trades'] = { added: [], enabled: [], disabled: [] };
  for (const t of next.trades) {
    const c = curTrades.get(t.key);
    if (!c) {
      if (t.enabled) trades.added.push(t.key);
    } else if (!c.enabled && t.enabled) trades.enabled.push(t.key);
    else if (c.enabled && !t.enabled) trades.disabled.push(t.key);
  }
  for (const c of current.trades) if (c.enabled && !next.trades.some((t) => t.key === c.key)) trades.disabled.push(c.key);

  const settings = Object.entries(next.settings)
    .filter(([k, v]) => v !== null && !same(current.settings[k], v))
    .map(([key, to]) => ({ key, from: current.settings[key] ?? null, to }));

  const curFields = new Map(current.custom_fields.map((f) => [f.key, f]));
  const custom_fields: ConfigDiff['custom_fields'] = { added: [], changed: [] };
  for (const f of next.custom_fields) {
    const c = curFields.get(f.key);
    if (!c) custom_fields.added.push(f.key);
    else if (!same(c, f)) custom_fields.changed.push(f.key);
  }

  const seats = diffSeats(next.seats, current.seats, existingUserEmails);
  const has_changes =
    tenant.length > 0 ||
    roles.added.length + roles.enabled.length + roles.disabled.length > 0 ||
    permissions.granted.length + permissions.revoked.length > 0 ||
    seats.new.length + seats.removed.length > 0 ||
    trades.added.length + trades.enabled.length + trades.disabled.length > 0 ||
    settings.length > 0 ||
    custom_fields.added.length + custom_fields.changed.length > 0;

  return { first_apply: !current.applied_before, tenant, roles, permissions, seats, trades, settings, custom_fields, has_changes };
}
