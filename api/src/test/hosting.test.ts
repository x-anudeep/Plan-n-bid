import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { clearSentEmails } from '../lib/email.js';
import { setup } from './helpers.js';

const web = mkdtempSync(join(tmpdir(), 'pnb-web-'));
mkdirSync(join(web, 'assets'));
writeFileSync(join(web, 'index.html'), '<!doctype html><title>PLAN N BID</title><div id="root"></div>');
writeFileSync(join(web, 'assets', 'app.js'), 'console.log(1)');

describe('one server: API + built web app + desktop mailbox', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    clearSentEmails();
    t = await setup({ config: { webDist: web, mailbox: true, devAuth: false } });
  });
  afterAll(async () => {
    await t.close();
  });

  it('serves the web app, its assets, and index.html for app routes (refresh-safe)', async () => {
    for (const url of ['/', '/team', '/customer/signup?next=%2Fcustomer']) {
      const r = await t.app.inject({ url });
      expect(r.statusCode, url).toBe(200);
      expect(r.headers['content-type']).toMatch(/text\/html/);
      expect(r.body).toContain('PLAN N BID');
    }
    expect((await t.app.inject({ url: '/assets/app.js' })).body).toBe('console.log(1)');
  });

  it('unknown API routes stay JSON 404s', async () => {
    const r = await t.app.inject({ url: '/api/staff/v1/nope' });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ code: 'not_found', message: 'Not found.', field: null });
  });

  it('the mailbox lists emails sent on this machine, newest first', async () => {
    await t.app.inject({ method: 'POST', url: '/api/staff/v1/auth/email-link', payload: { email: 'pm@usstair.test' } });
    const box = (await t.app.inject({ url: '/api/dev/mailbox' })).json();
    expect(box[0]).toMatchObject({ to: 'pm@usstair.test', subject: 'Sign in to PLAN N BID' });
  });

  it('the mailbox can never be on in production', () => {
    expect(loadConfig({ NODE_ENV: 'production', MAILBOX: '1' }).mailbox).toBe(false);
  });
});

describe('without the mailbox', () => {
  it('is a 404', async () => {
    const t = await setup();
    expect((await t.app.inject({ url: '/api/dev/mailbox' })).statusCode).toBe(404);
    await t.close();
  });
});
