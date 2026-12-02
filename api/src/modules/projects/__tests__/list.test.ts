import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup, T1, U } from '../../../test/helpers.js';

type Item = { id: string; number: string; estimator_id: string | null; stage: string };
type Page = { items: Item[]; next_cursor: string | null; counts?: { total: number; unassigned: number; by_stage: Record<string, number> } };

describe('GET /projects', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  const list = async (user: string, qs = '') => {
    const res = await t.app.inject({ url: `/api/staff/v1/projects${qs}`, headers: t.as(user) });
    return { status: res.statusCode, body: res.json() as Page };
  };
  const numbers = (p: Page) => p.items.map((i) => i.number).sort();

  beforeAll(async () => {
    t = await setup();
  });
  afterAll(async () => {
    await t.close();
  });

  it('401 without a session', async () => {
    expect((await t.app.inject({ url: '/api/staff/v1/projects' })).statusCode).toBe(401);
  });

  it('projects.manage sees every project in its own tenant, never another tenant', async () => {
    const { body } = await list(U.admin);
    expect(numbers(body)).toEqual(['B-2575', 'B-2581', 'B-2590', 'B-2598', 'B-2605', 'B-2611', 'B-2612']);
    const other = await list(U.otherAdmin);
    expect(numbers(other.body)).toEqual(['B-0001']);
  });

  it('an estimator without projects.manage sees only projects assigned to them', async () => {
    const { body } = await list(U.evan);
    expect(numbers(body)).toEqual(['B-2590', 'B-2605']);
    expect(body.items.every((i) => i.estimator_id === U.evan)).toBe(true);
    // Asking for someone else's or unassigned projects still returns only their own (i.e. none).
    expect((await list(U.evan, `?estimator=${U.erin}`)).body.items).toEqual([]);
    expect((await list(U.evan, '?estimator=unassigned')).body.items).toEqual([]);
  });

  it('returns the Project shape', async () => {
    const { body } = await list(U.admin, '?q=B-2590');
    expect(body.items[0]).toMatchObject({
      number: 'B-2590',
      customer: { name: 'BuildCo General Contractors' },
      estimator: { id: U.evan, name: 'Evan Estimator' },
      value: 265000,
      value_is_estimate: false,
      open_items: 0,
      next_step: 'Waiting on customer',
      stage: 'quotation_sent',
    });
  });

  it('q searches number, name and customer company, case-insensitive', async () => {
    expect(numbers((await list(U.admin, '?q=b-261')).body)).toEqual(['B-2611', 'B-2612']);
    expect(numbers((await list(U.admin, '?q=MESA')).body)).toEqual(['B-2612']);
    expect(numbers((await list(U.admin, '?q=steelworks')).body)).toEqual(['B-2575', 'B-2605']);
  });

  it('q treats % and _ literally', async () => {
    expect((await list(U.admin, '?q=%25')).body.items).toEqual([]);
    expect((await list(U.admin, '?q=_')).body.items).toEqual([]);
  });

  it('filters combine: q + stage + estimator', async () => {
    expect(numbers((await list(U.admin, '?q=stair&stage=takeoff')).body)).toEqual(['B-2605']);
    expect(numbers((await list(U.admin, '?stage=new,takeoff')).body)).toEqual(['B-2605', 'B-2611', 'B-2612']);
    expect(numbers((await list(U.admin, '?stage=new&stage=estimate')).body)).toEqual(['B-2598', 'B-2611', 'B-2612']);
    expect(numbers((await list(U.admin, '?estimator=unassigned')).body)).toEqual(['B-2611', 'B-2612']);
    expect(numbers((await list(U.admin, `?estimator=${U.evan}&q=chandler`)).body)).toEqual(['B-2590']);
    expect(numbers((await list(U.pm, '?estimator=me')).body)).toEqual(['B-2575']);
    expect((await list(U.admin, '?q=mesa&stage=takeoff')).body.items).toEqual([]);
  });

  it('counts ignore the stage filter but respect visibility and q', async () => {
    const all = await list(U.admin, '?stage=awarded');
    expect(all.body.counts).toMatchObject({ total: 7, unassigned: 2, by_stage: { new: 2, awarded: 1, takeoff: 1 } });
    const mine = await list(U.evan);
    expect(mine.body.counts).toMatchObject({ total: 2, unassigned: 0 });
  });

  it('rejects bad input with { code, message, field }', async () => {
    const bad = await list(U.admin, '?limit=101');
    expect(bad.status).toBe(422);
    expect(bad.body).toMatchObject({ code: 'invalid', field: 'limit' });
    expect((await list(U.admin, '?stage=bogus')).status).toBe(422);
    expect((await list(U.admin, '?estimator=someone')).status).toBe(422);
    const cur = await list(U.admin, '?cursor=garbage');
    expect(cur.status).toBe(422);
    expect(cur.body).toMatchObject({ code: 'invalid_cursor', field: 'cursor' });
  });

  it('default limit is 25', async () => {
    // Add 30 projects to tenant 1 so the default page is full.
    for (let i = 0; i < 30; i++) {
      await t.db.query(
        `INSERT INTO projects (tenant_id, number, name, due_at) VALUES ($1, $2, $3, now() + ($4 || ' hours')::interval)`,
        [T1, `X-${i}`, `Bulk ${i}`, String(i)],
      );
    }
    const { body } = await list(U.admin);
    expect(body.items).toHaveLength(25);
    expect(body.next_cursor).toBeTruthy();
  });

  it('paging returns every row exactly once, in a stable order, including ties and missing due dates', async () => {
    // Ties on due_at and rows with no due date.
    await t.db.query(
      `INSERT INTO projects (tenant_id, number, name, due_at)
       SELECT $1, 'TIE-' || g, 'Tie ' || g, date_trunc('day', now()) + interval '20 days' FROM generate_series(1, 5) g`,
      [T1],
    );
    await t.db.query(`INSERT INTO projects (tenant_id, number, name) SELECT $1, 'NODATE-' || g, 'No date ' || g FROM generate_series(1, 4) g`, [T1]);

    const full = await list(U.admin, '?limit=100');
    const expected = full.body.items.map((i) => i.id);
    expect(expected.length).toBe(7 + 30 + 5 + 4);

    for (const size of [1, 3, 7]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const r: { body: Page } = await list(U.admin, `?limit=${size}${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...r.body.items.map((i) => i.id));
        cursor = r.body.next_cursor;
        pages++;
      } while (cursor && pages < 100);
      expect(seen).toEqual(expected);
      expect(new Set(seen).size).toBe(seen.length);
    }
  });

  it('GET /projects/{id}: other tenant → 404; estimator → 404 for a project not assigned to them', async () => {
    const id = '00000000-0000-4000-e000-000000000001';
    expect((await t.app.inject({ url: `/api/staff/v1/projects/${id}`, headers: t.as(U.admin) })).statusCode).toBe(200);
    expect((await t.app.inject({ url: `/api/staff/v1/projects/${id}`, headers: t.as(U.otherAdmin) })).statusCode).toBe(404);
    expect((await t.app.inject({ url: `/api/staff/v1/projects/${id}`, headers: t.as(U.evan) })).statusCode).toBe(404);
    expect((await t.app.inject({ url: `/api/staff/v1/projects/not-a-uuid`, headers: t.as(U.admin) })).statusCode).toBe(404);
  });
});
