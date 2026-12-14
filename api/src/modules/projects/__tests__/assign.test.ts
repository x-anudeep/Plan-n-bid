import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, U } from '../../../test/helpers.js';

const B2611 = '00000000-0000-4000-e000-000000000001';
const OTHER_TENANT_PROJECT = '00000000-0000-4000-e000-000000000009';

describe('PATCH /projects/{id}', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    t = await setup();
  });
  afterEach(async () => {
    await t.close();
  });

  const patch = (user: string, id: string, body: unknown) =>
    t.app.inject({ method: 'PATCH', url: `/api/staff/v1/projects/${id}`, headers: t.as(user), payload: body as object });

  it('admin assigns an estimator; writes activity and audit_log', async () => {
    const res = await patch(U.admin, B2611, { estimator_id: U.evan });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ estimator_id: U.evan, estimator: { name: 'Evan Estimator' } });

    const act = await t.db.query<{ verb: string; actor_id: string }>(`SELECT verb, actor_id FROM activity WHERE project_id = $1`, [B2611]);
    expect(act.rows).toEqual([{ verb: 'assigned', actor_id: U.admin }]);
    const audit = await t.db.query<{ action: string; before: unknown; after: unknown }>(
      `SELECT action, before, after FROM audit_log WHERE entity_id = $1`,
      [B2611],
    );
    expect(audit.rows).toEqual([{ action: 'project.update', before: { estimator_id: null }, after: { estimator_id: U.evan } }]);
  });

  it('null unassigns', async () => {
    await patch(U.admin, B2611, { estimator_id: U.evan });
    const res = await patch(U.admin, B2611, { estimator_id: null });
    expect(res.json()).toMatchObject({ estimator_id: null, estimator: null });
    const act = await t.db.query<{ verb: string }>(`SELECT verb FROM activity WHERE project_id = $1 ORDER BY at, verb`, [B2611]);
    expect(act.rows.map((r) => r.verb).sort()).toEqual(['assigned', 'unassigned']);
  });

  it('a pm (projects.manage) can assign, and may assign themselves', async () => {
    expect((await patch(U.pm, B2611, { estimator_id: U.pm })).statusCode).toBe(200);
  });

  it('an estimator without projects.manage gets 403, even on their own project', async () => {
    const res = await patch(U.evan, '00000000-0000-4000-e000-000000000003', { estimator_id: U.erin });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'forbidden' });
    expect((await patch(U.evan, B2611, { estimator_id: U.evan })).statusCode).toBe(403);
  });

  it('cannot assign a user from another tenant', async () => {
    const res = await patch(U.admin, B2611, { estimator_id: U.otherEstimator });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'invalid_estimator', field: 'estimator_id' });
  });

  it('cannot assign a deactivated user', async () => {
    expect((await patch(U.admin, B2611, { estimator_id: U.departed })).json()).toMatchObject({ code: 'invalid_estimator' });
  });

  it('cannot assign someone without the estimator or pm role', async () => {
    expect((await patch(U.admin, B2611, { estimator_id: U.paul })).json()).toMatchObject({ code: 'invalid_estimator' });
  });

  it('cannot assign someone whose estimator role is disabled for the tenant', async () => {
    await t.db.query(`UPDATE tenant_roles SET enabled = false WHERE key = 'estimator' AND tenant_id = '00000000-0000-4000-a000-000000000001'`);
    expect((await patch(U.admin, B2611, { estimator_id: U.evan })).statusCode).toBe(422);
  });

  it('tenant B gets 404 on tenant A project (and cannot change it)', async () => {
    const res = await patch(U.otherAdmin, B2611, { estimator_id: U.otherEstimator });
    expect(res.statusCode).toBe(404);
    const row = await t.db.query<{ estimator_id: string | null }>(`SELECT estimator_id FROM projects WHERE id = $1`, [B2611]);
    expect(row.rows[0]!.estimator_id).toBeNull();
    // and tenant A cannot touch tenant B's project
    expect((await patch(U.admin, OTHER_TENANT_PROJECT, { name: 'x' })).statusCode).toBe(404);
  });

  it('edits ProjectInput fields and rejects unknown ones', async () => {
    await t.db.query(
      `INSERT INTO custom_field_definitions (tenant_id, entity, key, label, type) VALUES ('00000000-0000-4000-a000-000000000001', 'project', 'po_ref', 'PO ref', 'text')`,
    );
    const ok = await patch(U.admin, B2611, { name: 'Renamed', due_at: '2027-01-15', price_scope: ['stairs', 'railings'], custom_fields: { po_ref: 'X1' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ name: 'Renamed', price_scope: ['stairs', 'railings'], custom_fields: { po_ref: 'X1' } });
    expect(ok.json().due_at).toMatch(/^2027-01-15/);

    const bad = await patch(U.admin, B2611, { tenant_id: '00000000-0000-4000-a000-000000000002' });
    expect(bad.statusCode).toBe(422);
    expect((await patch(U.admin, B2611, { name: '' })).json()).toMatchObject({ code: 'invalid', field: 'name' });
    expect((await patch(U.admin, B2611, { customer_company_id: '00000000-0000-4000-d000-000000000009' })).json()).toMatchObject({
      code: 'invalid_customer',
    });
  });

  it('the assigned estimator sees it in My projects; a second estimator does not (README §8 step 7)', async () => {
    await patch(U.admin, B2611, { estimator_id: U.evan });
    const mine = await t.app.inject({ url: '/api/staff/v1/projects?estimator=me', headers: t.as(U.evan) });
    expect(mine.json().items.map((p: { id: string }) => p.id)).toContain(B2611);
    const erin = await t.app.inject({ url: '/api/staff/v1/projects?estimator=me', headers: t.as(U.erin) });
    expect(erin.json().items.map((p: { id: string }) => p.id)).not.toContain(B2611);
    expect((await t.app.inject({ url: `/api/staff/v1/projects/${B2611}`, headers: t.as(U.erin) })).statusCode).toBe(404);
  });
});
