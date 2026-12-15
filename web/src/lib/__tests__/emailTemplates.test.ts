// The email sender (supabase/functions/send-emails) must have a template for every email the database queues.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Deno code (imports end in .ts), so load it at run time instead of type-checking it with the web app.
type Rendered = { subject: string; html: string; text: string };
const mod = '../../../../supabase/functions/send-emails/templates.ts';
const { render } = (await import(/* @vite-ignore */ new URL(mod, import.meta.url).href)) as { render: (t: string, p: Record<string, unknown>, url?: string) => Rendered };

const root = join(__dirname, '../../../../supabase/migrations');
const sql = readdirSync(root).map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
// 'template_name' literals next to email_outbox inserts, plus the proposal_<decision> family.
const queued = new Set([...sql.matchAll(/'([a-z_]+)'(?=,\s*(?:jsonb_build_object|'?\{))/g)].map((m) => m[1]!));
['proposal_accepted', 'proposal_rejected', 'revision_requested', 'request_accepted', 'request_declined'].forEach((t) => queued.add(t));

test('every queued email has a template, with a live-site link and escaped text', () => {
  expect(queued.size).toBeGreaterThan(15);
  for (const t of queued) {
    const out = render(t, { title: 'Ridgeline <Medical>', project_id: 'p1', bid_request_id: 'b1', org: 'Vera', by: 'Ada', email: 'a@b.co', role: 'pm', vendor: 'Vera', body: 'Hi', from: 'Chris', changes: 'x', version: 2, type: 'stairs', name: 'Dana', items: 3 });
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
