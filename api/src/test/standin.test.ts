import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup, U } from './helpers.js';

describe('stand-in foundation', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { t = await setup(); });
  afterAll(async () => { await t.close(); });

  it('401 without a dev user, /me with one', async () => {
    expect((await t.app.inject({ url: '/api/staff/v1/me' })).statusCode).toBe(401);
    const res = await t.app.inject({ url: '/api/staff/v1/me', headers: t.as(U.pm) });
    expect(res.json()).toMatchObject({ roles: ['estimator', 'pm'], portal: 'staff' });
  });

  it('deactivated users are rejected', async () => {
    expect((await t.app.inject({ url: '/api/staff/v1/me', headers: t.as(U.departed) })).statusCode).toBe(401);
  });
});
