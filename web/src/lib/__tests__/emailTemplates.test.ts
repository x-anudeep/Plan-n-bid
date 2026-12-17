// The email sender (supabase/functions/send-emails) must have a template for every email the database queues.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Deno code: its imports end in .ts, which the web app's TypeScript settings don't allow.
// @ts-expect-error TS5097 (Deno-style .ts import)
import { render } from '../../../../supabase/functions/send-emails/templates.ts';

const root = join(__dirname, '../../../../supabase/migrations');
const sql = readdirSync(root).map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
// 'template_name' literals next to email_outbox inserts, plus the proposal_<decision> family.
const queued = new Set([...sql.matchAll(/'([a-z_]+)'(?=,\s*(?:jsonb_build_object|'?\{))/g)].map((m) => m[1]!));
['proposal_accepted', 'proposal_rejected', 'revision_requested', 'request_accepted', 'request_declined'].forEach((t) => queued.add(t));

test('every queued email has a template, with a live-site link and escaped text', () => {
  expect(queued.size).toBeGreaterThan(15);
  for (const t of queued) {
    const out = render(t, { title: 'Ridgeline <Medical>', project_id: 'p1', bid_request_id: 'b1', org: 'Vera', by: 'Ada', email: 'a@b.co', role: 'pm', vendor: 'Vera', body: 'Hi', from: 'Chris', changes: 'x', version: 2, type: 'stairs', name: 'Dana', items: 3, org_name: 'Vera Glass', invite_id: 'i1' });
    expect(out.subject, t).not.toMatch(/&#|undefined|null/);
    expect(out.html, t).toContain('https://plan-n-bid.anudeep-cherukupalli.workers.dev/');
    expect(out.html, t).not.toContain('localhost');
    expect(out.html, t).not.toContain('<Medical>');
    expect(out.text, t).toContain('PLAN N BID');
  }
});

test('APP_URL wins over the default and trailing slashes are dropped', () => {
  expect(render('account_approved', {}, 'https://app.example.com/').html).toContain('href="https://app.example.com/"');
});

test('customer invites link to the invite page; existing accounts are asked to accept', () => {
  const fresh = render('customer_invite', { invite_id: 'i1', org_name: 'Vera <Glass>', from: 'Ada', message: 'Send us the plans', existing: false });
  expect(fresh.html).toContain('/customer-invite/i1');
  expect(fresh.html).toContain('Create my account');
  expect(fresh.html).not.toContain('<Glass>');
  expect(render('customer_invite', { invite_id: 'i1', org_name: 'Vera', from: 'Ada', existing: true }).html).toContain('Accept the invite');
  expect(render('extraction_done', { project_id: 'p1', name: 'a.pdf', title: 'T', items: 2, for_vendor: true }).html).toContain('/vendor/projects/p1/takeoff');
});
