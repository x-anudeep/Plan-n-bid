import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearSentEmails, sentEmails } from '../../../lib/email.js';
import { setup, T1, T2, U } from '../../../test/helpers.js';

const B2590 = '00000000-0000-4000-e000-000000000005';
const B2611 = '00000000-0000-4000-e000-000000000001';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  t = await setup();
  clearSentEmails();
});
afterEach(async () => {
  await t.close();
});

const get = (user: string, url: string) => t.app.inject({ url: `/api/staff/v1${url}`, headers: t.as(user) });
const post = (user: string, url: string, body: unknown) =>
  t.app.inject({ method: 'POST', url: `/api/staff/v1${url}`, headers: t.as(user), payload: body as object });

describe('GET /home', () => {
  it('manager: counts, assign list, estimator load', async () => {
    const res = await get(U.admin, '/home');
    expect(res.statusCode).toBe(200);
    const h = res.json();
    expect(h.counts).toEqual({
      new_unassigned: 2,
      due_this_week: 3,
      waiting_on_customer: 1,
      quoted_awaiting_value: 265000,
      accepted_30d_count: 1,
      accepted_30d_value: 98000,
    });
    expect(h.assign.map((p: { number: string }) => p.number)).toEqual(['B-2611', 'B-2612']);
    expect(h.estimators.map((e: { name: string; open_count: number }) => [e.name, e.open_count])).toEqual([
      ['Erin Estimator', 2],
      ['Evan Estimator', 2],
      ['Priya PM', 0],
    ]);
  });

  it('without projects.manage: own counts only, no assign list or estimator load', async () => {
    const h = (await get(U.evan, '/home')).json();
    expect(h.counts).toMatchObject({ new_unassigned: 0, waiting_on_customer: 1, quoted_awaiting_value: 265000 });
    expect(h.assign).toEqual([]);
    expect(h.estimators).toEqual([]);
  });

  it('tenant isolation: another tenant sees only its own numbers', async () => {
    const h = (await get(U.otherAdmin, '/home')).json();
    expect(h.counts.new_unassigned).toBe(1);
    expect(h.estimators.map((e: { name: string }) => e.name)).toEqual(['Sam Second']);
  });

  it('GET /estimators requires projects.manage', async () => {
    expect((await get(U.evan, '/estimators')).statusCode).toBe(403);
    expect((await get(U.admin, '/estimators')).json()).toHaveLength(3);
  });
});

describe('POST /projects', () => {
  it('creates with the next number for the tenant and logs activity', async () => {
    const res = await post(U.admin, '/projects', {
      name: 'Phoenix Sky Harbor Stair 9',
      customer_company_id: '00000000-0000-4000-d000-000000000001',
      contact_email: 'jordan@buildco.test',
      due_at: '2027-02-01T17:00:00Z',
      trade: 'stairs',
      estimator_id: U.erin,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ number: 'B-2613', stage: 'new', source: 'staff', estimator: { name: 'Erin Estimator' } });
    const act = await t.db.query<{ verb: string }>(`SELECT verb FROM activity WHERE project_id = $1 ORDER BY verb`, [res.json().id]);
    expect(act.rows.map((r) => r.verb)).toEqual(['assigned', 'created']);
  });

  it('numbers are per tenant', async () => {
    const res = await post(U.otherAdmin, '/projects', { name: 'Other tenant job' });
    expect(res.json().number).toBe('B-1001');
  });

  it('concurrent creates never share a number', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => post(U.admin, '/projects', { name: `Parallel ${i}` })));
    expect(results.every((r) => r.statusCode === 201)).toBe(true);
    const nums = results.map((r) => r.json().number).sort();
    expect(nums).toEqual(['B-2613', 'B-2614', 'B-2615', 'B-2616', 'B-2617', 'B-2618']);
  });

  it('requires projects.manage, a name, and a customer from this tenant', async () => {
    expect((await post(U.evan, '/projects', { name: 'x' })).statusCode).toBe(403);
    expect((await post(U.admin, '/projects', {})).json()).toMatchObject({ code: 'invalid', field: 'name' });
    expect((await post(U.admin, '/projects', { name: 'x', customer_company_id: '00000000-0000-4000-d000-000000000009' })).json()).toMatchObject({
      code: 'invalid_customer',
    });
    expect((await post(U.admin, '/projects', { name: 'x', estimator_id: U.otherEstimator })).json()).toMatchObject({
      code: 'invalid_estimator',
    });
  });
});

describe('customers', () => {
  it('search is tenant-scoped', async () => {
    const res = (await get(U.admin, '/customers?q=build')).json();
    expect(res.items.map((c: { name: string }) => c.name)).toEqual(['BuildCo General Contractors']);
    expect((await get(U.admin, '/customers?q=other')).json().items).toEqual([]);
  });

  it('create, duplicate, permission', async () => {
    const created = await post(U.admin, '/customers', { name: 'Desert Builders', email_domain: 'Desert.test', persona: 'gc' });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ name: 'Desert Builders', email_domain: 'desert.test' });
    expect((await post(U.admin, '/customers', { name: 'desert builders' })).statusCode).toBe(409);
    expect((await post(U.evan, '/customers', { name: 'Nope' })).statusCode).toBe(403);
    // Same name in another tenant is fine.
    expect((await post(U.otherAdmin, '/customers', { name: 'Desert Builders' })).statusCode).toBe(201);
  });
});

function multipart(file: { name: string; content: string }, fields: Record<string, string> = {}) {
  const boundary = '----pnbtest' + Math.random().toString(16).slice(2);
  const parts = Object.entries(fields).map(
    ([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
  );
  parts.push(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/pdf\r\n\r\n${file.content}\r\n`,
  );
  parts.push(`--${boundary}--\r\n`);
  return { payload: Buffer.from(parts.join('')), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

describe('files', () => {
  const upload = (user: string, id: string, name: string, content: string) => {
    const m = multipart({ name, content }, { kind: 'drawings' });
    return t.app.inject({ method: 'POST', url: `/api/staff/v1/projects/${id}/files`, headers: { ...t.as(user), ...m.headers }, payload: m.payload });
  };

  it('stores the file and versions repeated names', async () => {
    const a = await upload(U.admin, B2611, 'plans.pdf', 'PDFDATA');
    expect(a.statusCode).toBe(201);
    expect(a.json()).toMatchObject({ file_name: 'plans.pdf', kind: 'drawings', size_bytes: 7, version: 1 });
    expect((await upload(U.admin, B2611, 'plans.pdf', 'PDFDATA2')).json().version).toBe(2);
    expect((await get(U.admin, `/projects/${B2611}/files`)).json().items).toHaveLength(2);
  });

  it('enforces the tenant upload limit', async () => {
    await t.db.query(`UPDATE tenants SET settings = settings || '{"upload_limit_mb": 0.00001}' WHERE id = $1`, [T1]);
    const res = await upload(U.admin, B2611, 'big.pdf', 'x'.repeat(200));
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: 'too_large', field: 'file' });
    expect((await t.db.query(`SELECT 1 FROM project_files`)).rows).toHaveLength(0);
  });

  it('only people who can see the project can upload; other tenants get 404', async () => {
    expect((await upload(U.erin, B2611, 'a.pdf', 'x')).statusCode).toBe(404);
    expect((await upload(U.otherAdmin, B2611, 'a.pdf', 'x')).statusCode).toBe(404);
    expect((await upload(U.evan, B2590, 'a.pdf', 'x')).statusCode).toBe(201);
  });
});

describe('notify-customer', () => {
  it('emails the contact and logs activity', async () => {
    const res = await post(U.admin, `/projects/${B2611}/notify-customer`, { message: 'Thanks!' });
    expect(res.json()).toEqual({ sent: true, to: 'jordan@buildco.test' });
    expect(sentEmails().at(-1)).toMatchObject({ to: 'jordan@buildco.test' });
    expect(sentEmails().at(-1)!.text).toContain('B-2611');
  });

  it('other tenant → 404', async () => {
    expect((await post(U.otherAdmin, `/projects/${B2611}/notify-customer`, {})).statusCode).toBe(404);
  });
});

describe('GET /projects/export (CSV)', () => {
  const rows = (csv: string) => csv.trim().split('\r\n');

  it('manager gets all rows; estimator only their own', async () => {
    const all = await get(U.admin, '/projects/export');
    expect(all.headers['content-type']).toContain('text/csv');
    expect(all.headers['content-disposition']).toContain('attachment');
    expect(rows(all.body)).toHaveLength(1 + 7);
    expect(rows(all.body)[0]).toMatch(/^Number,Project,Customer,Stage,Estimator/);

    const mine = await get(U.evan, '/projects/export');
    const r = rows(mine.body);
    expect(r).toHaveLength(1 + 2);
    expect(r.slice(1).every((l) => l.includes('Evan Estimator'))).toBe(true);
  });

  it('applies the same filters as the list', async () => {
    const r = rows((await get(U.admin, '/projects/export?stage=new&q=mesa')).body);
    expect(r).toHaveLength(2);
    expect(r[1]).toContain('B-2612');
  });

  it('never leaks another tenant', async () => {
    expect((await get(U.otherAdmin, '/projects/export')).body).not.toContain('B-26');
    await t.db.query(`UPDATE projects SET name = '=HYPERLINK("x")' WHERE tenant_id = $1`, [T2]);
    expect((await get(U.otherAdmin, '/projects/export')).body).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
