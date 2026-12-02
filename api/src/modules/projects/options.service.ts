import type { Queryable } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { invalid } from '../../middleware/errors.js';

/** Used until a tenant has run onboarding. */
const DEFAULT_TRADES = [
  { key: 'stairs', label: 'Stairs' },
  { key: 'railings', label: 'Railings' },
  { key: 'windows', label: 'Windows' },
  { key: 'ladders', label: 'Ladders' },
  { key: 'misc_metals', label: 'Misc metals' },
];
const DEFAULT_SCOPE = ['Fabricate', 'Install', 'Delivery', 'Engineering', 'Galvanizing', 'Paint'];
const ALL_PERSONAS = ['gc', 'erector', 'owner', 'architect_engineer', 'other'];

export type CustomFieldDef = { key: string; label: string; type: 'text' | 'number' | 'date' | 'select' | 'bool'; options: string[] | null; required: boolean };

export async function customFieldDefs(tx: Queryable, ctx: Ctx): Promise<CustomFieldDef[]> {
  const { rows } = await tx.query<CustomFieldDef>(
    `SELECT key, label, type, options, required FROM custom_field_definitions WHERE tenant_id = $1 AND entity = 'project' ORDER BY created_at, key`,
    [ctx.tenantId],
  );
  return rows;
}

/**
 * GET /projects/options: what the New project screen offers, from the tenant's onboarding
 * config (trades, price-scope options, custom fields, customer types, upload limit).
 */
export async function projectOptions(tx: Queryable, ctx: Ctx) {
  const t = await tx.query<{ settings: Record<string, unknown> }>(`SELECT settings FROM tenants WHERE id = $1`, [ctx.tenantId]);
  const settings = t.rows[0]?.settings ?? {};
  const tr = await tx.query<{ key: string; label: string }>(
    `SELECT key, label FROM tenant_trades WHERE tenant_id = $1 AND enabled ORDER BY created_at, key`,
    [ctx.tenantId],
  );
  const trades = tr.rows.length ? tr.rows : DEFAULT_TRADES;
  const configured = (settings.price_scope_options ?? {}) as Record<string, string[]>;
  const price_scope_options = Object.fromEntries(trades.map((x) => [x.key, configured[x.key] ?? DEFAULT_SCOPE]));
  const personas = Array.isArray(settings.customer_personas) ? (settings.customer_personas as string[]) : ALL_PERSONAS;
  return {
    trades,
    price_scope_options,
    custom_fields: await customFieldDefs(tx, ctx),
    customer_personas: personas,
    upload_limit_mb: Number(settings.upload_limit_mb) > 0 ? Number(settings.upload_limit_mb) : 50,
  };
}

/**
 * Checks project custom_fields against the tenant's definitions. Unknown keys and wrong
 * types are rejected; `requireAll` (on create) also enforces required fields.
 * Returns the values normalised (numbers as numbers, booleans as booleans).
 */
export function validateCustomFields(defs: CustomFieldDef[], values: Record<string, unknown>, requireAll: boolean) {
  const out: Record<string, unknown> = {};
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const [k, v] of Object.entries(values)) {
    const d = byKey.get(k);
    if (!d) throw invalid(`custom_fields.${k}`, 'This field is not set up for your company.');
    if (v === null || v === '') {
      out[k] = null;
      continue;
    }
    const bad = () => invalid(`custom_fields.${k}`, `${d.label}: enter a valid value.`);
    switch (d.type) {
      case 'number': {
        const n = typeof v === 'number' ? v : Number(v);
        if (!Number.isFinite(n)) throw bad();
        out[k] = n;
        break;
      }
      case 'bool':
        if (typeof v !== 'boolean') throw bad();
        out[k] = v;
        break;
      case 'date':
        if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) throw bad();
        out[k] = v;
        break;
      case 'select':
        if (typeof v !== 'string' || !(d.options ?? []).includes(v)) throw bad();
        out[k] = v;
        break;
      default:
        if (typeof v !== 'string' || v.length > 500) throw bad();
        out[k] = v;
    }
  }
  if (requireAll) {
    for (const d of defs) {
      if (d.required && (out[d.key] === undefined || out[d.key] === null)) {
        throw invalid(`custom_fields.${d.key}`, `${d.label} is required.`);
      }
    }
  }
  return out;
}
