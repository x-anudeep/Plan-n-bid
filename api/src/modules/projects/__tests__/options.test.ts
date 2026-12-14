import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, T1, U } from '../../../test/helpers.js';

const B2611 = '00000000-0000-4000-e000-000000000001';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  t = await setup();
  await t.db.query(
    `INSERT INTO custom_field_definitions (tenant_id, entity, key, label, type, options, required) VALUES
       ($1, 'project', 'bond_required', 'Bond required', 'bool', NULL, true),
       ($1, 'project', 'wage_type', 'Wage type', 'select', '["Prevailing", "Open shop"]', false),
       ($1, 'project', 'gc_number', 'GC number', 'number', NULL, false)`,
    [T1],
  );
});
afterEach(async () => {
  await t.close();
});

const post = (user: string, body: unknown) =>
  t.app.inject({ method: 'POST', url: '/api/staff/v1/projects', headers: t.as(user), payload: body as object });
const patch = (user: string, body: unknown) =>
  t.app.inject({ method: 'PATCH', url: `/api/staff/v1/projects/${B2611}`, headers: t.as(user), payload: body as object });

describe('GET /projects/options', () => {
  it('returns the tenant onboarding config, defaults before onboarding', async () => {
    await t.db.query(`DELETE FROM tenant_trades WHERE tenant_id = $1`, [T1]);
    await t.db.query(`INSERT INTO tenant_trades (tenant_id, key, label) VALUES ($1, 'stairs', 'Stairs'), ($1, 'railings', 'Railings')`, [T1]);
    await t.db.query(
      `UPDATE tenants SET settings = settings || '{"price_scope_options": {"stairs": ["Fabricate", "Galvanizing"]}, "customer_personas": ["gc"]}' WHERE id = $1`,
      [T1],
    );
    const o = (await t.app.inject({ url: '/api/staff/v1/projects/options', headers: t.as(U.evan) })).json();
    // Same insert time → ordered by key.
    expect(o.trades).toEqual([
      { key: 'railings', label: 'Railings' },
      { key: 'stairs', label: 'Stairs' },
    ]);
    expect(o.price_scope_options.stairs).toEqual(['Fabricate', 'Galvanizing']);
    expect(o.price_scope_options.railings).toContain('Install');
    expect(o.customer_personas).toEqual(['gc']);
    expect(o.custom_fields.map((f: { key: string }) => f.key)).toEqual(['bond_required', 'gc_number', 'wage_type']);
    expect(o.upload_limit_mb).toBe(50);

    const other = (await t.app.inject({ url: '/api/staff/v1/projects/options', headers: t.as(U.otherAdmin) })).json();
    expect(other.custom_fields).toEqual([]);
    expect(other.trades).toHaveLength(5); // defaults
  });
});

describe('custom fields on projects', () => {
  it('create enforces required fields and types', async () => {
    expect((await post(U.admin, { name: 'x' })).json()).toMatchObject({ code: 'invalid', field: 'custom_fields.bond_required' });
    expect((await post(U.admin, { name: 'x', custom_fields: { bond_required: 'yes' } })).json()).toMatchObject({
      field: 'custom_fields.bond_required',
    });
    expect((await post(U.admin, { name: 'x', custom_fields: { bond_required: true, wage_type: 'Union' } })).json()).toMatchObject({
      field: 'custom_fields.wage_type',
    });
    expect((await post(U.admin, { name: 'x', custom_fields: { bond_required: true, nope: 1 } })).json()).toMatchObject({
      field: 'custom_fields.nope',
    });
    const ok = await post(U.admin, { name: 'x', custom_fields: { bond_required: true, wage_type: 'Prevailing', gc_number: '42' } });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().custom_fields).toEqual({ bond_required: true, wage_type: 'Prevailing', gc_number: 42 });
  });

  it('patch merges into existing values', async () => {
    expect((await patch(U.admin, { custom_fields: { wage_type: 'Open shop' } })).json().custom_fields).toEqual({ wage_type: 'Open shop' });
    expect((await patch(U.admin, { custom_fields: { gc_number: 7 } })).json().custom_fields).toEqual({ wage_type: 'Open shop', gc_number: 7 });
    expect((await patch(U.admin, { custom_fields: { gc_number: 'abc' } })).statusCode).toBe(422);
  });
});
