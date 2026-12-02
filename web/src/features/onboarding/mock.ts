/**
 * Mock-mode handlers for onboarding. Keeps answers in memory per tenant and builds a
 * simplified preview (seats, roles, settings) so the wizard and review can be clicked
 * through without the backend. The real generator is api/src/modules/onboarding/config.ts.
 */
import { registerMock, type MockRequest } from '../../app/mock/mockServer';
import { findSeedUser } from '../../app/mock/seed';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_LABELS, permissionsForRoles } from '../../app/permissions';
import type { Answers, ConfigDiff, Group, Job, Preview, Question, QuestionKey, Seat, TenantConfig } from './api';

const QUESTIONS: Omit<Question, 'answer'>[] = [
  { key: 'company', group: 'company', title: 'Company name and email domain', help: 'Your people sign in with this email domain.' },
  { key: 'business', group: 'company', title: 'What does your company do, and who manufactures?', help: 'Sets up your workspace for how you work. You can change it later.', optional: true },
  { key: 'portals', group: 'portals', title: 'Which portals will you use?', help: 'Your staff app is always on. The customer portal lets customers sign up, send plans and see quotations.', optional: true },
  { key: 'sign_in', group: 'sign_in', title: 'Do your staff use Microsoft 365 or Google Workspace?', help: 'They can sign in with it. Email sign-in links work too.' },
  { key: 'trades', group: 'trades', title: 'Which trades do you price?', help: 'Sets the trade list and price-scope options on projects.' },
  { key: 'team_size', group: 'team', title: 'Which jobs exist in your company, and how many people do each?', help: 'Count a person under each job they do.' },
  { key: 'people', group: 'people', title: 'Names and work emails for each person', help: 'Optional now. We invite everyone with an email when you apply.', optional: true },
  { key: 'multi_role', group: 'people', title: 'Does anyone do more than one job? Who?', help: 'They get one login with several roles.', optional: true },
  { key: 'quote_approver', group: 'approvals', title: 'Who approves quotations before they are sent?', help: 'Only this role (and admins) can send quotations.' },
  { key: 'po_approval', group: 'approvals', title: 'Who approves purchase orders, and above what amount?', help: 'Orders above the amount need this role.' },
  { key: 'detailing', group: 'approvals', title: 'Is detailing done in-house or by an outside firm?', help: 'In-house detailing adds a Detailer role.' },
  { key: 'customer_types', group: 'customers', title: 'Who are your customers?', help: 'Used for customer types on projects and in the portal.' },
  { key: 'policies', group: 'policies', title: 'How long is a quotation valid? Max upload size?', help: 'You can change these later.' },
  { key: 'restricted', group: 'policies', title: 'Do you take restricted or government projects? Who may open their files?', help: 'Only these roles can open files on restricted projects.' },
  { key: 'custom_fields', group: 'custom_fields', title: 'Any extra fields you track on every project?', help: 'For example "Bonding required" (yes/no).', optional: true },
];
const GROUP_LABELS: [string, string][] = [
  ['company', 'Company'],
  ['portals', 'Portals'],
  ['sign_in', 'Sign-in'],
  ['trades', 'Trades'],
  ['team', 'Team'],
  ['people', 'People'],
  ['approvals', 'Approvals'],
  ['customers', 'Customers'],
  ['policies', 'Policies'],
  ['custom_fields', 'Custom fields'],
];
const JOB_ROLE: Record<Job, string> = { estimating: 'estimator', project_management: 'pm', purchasing: 'purchasing', detailing: 'detailer', sales: 'sales' };

const store = new Map<string, { answers: Answers; status: 'not_started' | 'in_progress' | 'applied'; applied: TenantConfig | null }>();
export function resetOnboardingMock() {
  store.clear();
}

function ctx(req: MockRequest) {
  const u = findSeedUser(req.userId);
  if (!u || u.kind !== 'staff') return null;
  if (!permissionsForRoles(u.roles).includes('team.manage')) return 'forbidden' as const;
  if (!store.has(u.tenantId)) store.set(u.tenantId, { answers: {}, status: u.onboardingRequired ? 'not_started' : 'applied', applied: null });
  return store.get(u.tenantId)!;
}
const deny = (c: ReturnType<typeof ctx>) =>
  c === null
    ? { status: 401, body: { code: 'unauthorized', message: 'Please sign in.' } }
    : { status: 403, body: { code: 'forbidden', message: "You don't have permission to do that." } };

function build(a: Answers): TenantConfig {
  const outside = a.detailing?.mode === 'outside';
  const extra = new Map((a.multi_role?.people ?? []).map((p) => [p.name.trim().toLowerCase(), p.roles]));
  const seats: Seat[] = [];
  for (const p of a.people?.people ?? []) {
    const roles = [...new Set([JOB_ROLE[p.job], ...(extra.get(p.name.trim().toLowerCase()) ?? [])])].filter((r) => r !== 'admin' && !(outside && r === 'detailer'));
    seats.push({ name: p.name, email: p.email || null, role_keys: roles });
  }
  for (const [name, roles] of extra) {
    if (!seats.some((s) => s.name?.toLowerCase() === name)) seats.push({ name, email: null, role_keys: roles.filter((r) => r !== 'admin') });
  }
  for (const [job, role] of Object.entries(JOB_ROLE)) {
    if (outside && role === 'detailer') continue;
    const want = a.team_size?.[job as Job] ?? 0;
    for (let i = seats.filter((s) => s.role_keys.includes(role)).length; i < want; i++) seats.push({ name: null, email: null, role_keys: [role] });
  }
  const held = new Set(seats.flatMap((s) => s.role_keys));
  const roles = Object.keys(DEFAULT_ROLE_PERMISSIONS).map((key) => ({
    key,
    label: ROLE_LABELS[key] ?? key,
    is_system: key === 'admin' || key === 'supplier',
    enabled: key === 'admin' || (key !== 'supplier' && !(outside && key === 'detailer') && (!a.team_size || held.has(key))),
  }));
  const permissions: Record<string, string[]> = Object.fromEntries(Object.entries(DEFAULT_ROLE_PERMISSIONS).map(([k, v]) => [k, [...v]]));
  if (a.quote_approver) {
    for (const k of Object.keys(permissions)) if (k !== 'admin') permissions[k] = permissions[k]!.filter((p) => p !== 'quotations.send');
    if (a.quote_approver.role !== 'admin') permissions[a.quote_approver.role]!.push('quotations.send');
  }
  return {
    tenant: {
      name: a.company?.name ?? null,
      email_domain: a.company?.email_domain ?? null,
      sso_provider: a.sign_in && a.sign_in.provider !== 'none' ? a.sign_in.provider : null,
      email_link_enabled: a.sign_in ? a.sign_in.email_link || a.sign_in.provider === 'none' : true,
    },
    roles,
    permissions,
    trades: [...(a.trades?.keys ?? []), ...(a.trades?.other ?? [])].map((k) => ({ key: k, label: k.replace(/_/g, ' '), enabled: true })),
    seats,
    settings: {
      quotation_validity_days: a.policies?.quotation_validity_days ?? 30,
      upload_limit_mb: a.policies?.upload_limit_mb ?? 50,
      po_approval_limit: a.po_approval?.limit ?? null,
      po_approver_role: a.po_approval?.role ?? null,
      customer_personas: a.customer_types?.types ?? null,
      business_kind: a.business?.kind ?? null,
      manufacturing: a.business?.manufacturing ?? null,
      manufacturer_name: a.business?.manufacturing === 'outside' ? (a.business.manufacturer_name ?? null) : null,
      portals: { staff: true, customer: a.portals?.customer ?? true, supplier: false },
      restricted_projects: a.restricted ? { enabled: a.restricted.takes_restricted, allowed_roles: ['admin', ...a.restricted.allowed_roles] } : null,
    },
    custom_fields: (a.custom_fields?.fields ?? []).map((f) => ({ key: f.label.toLowerCase().replace(/\W+/g, '_'), label: f.label, type: f.type, options: f.options ?? null, required: f.required })),
  };
}

function diff(prev: TenantConfig | null, next: TenantConfig): ConfigDiff {
  const prevSeats = [...(prev?.seats ?? [])];
  const seatsNew: Seat[] = [];
  const unchanged: Seat[] = [];
  for (const s of next.seats) {
    const i = prevSeats.findIndex((p) => JSON.stringify(p) === JSON.stringify(s));
    if (i >= 0) {
      unchanged.push(s);
      prevSeats.splice(i, 1);
    } else seatsNew.push(s);
  }
  const was = new Map((prev?.roles ?? []).map((r) => [r.key, r.enabled]));
  const d: ConfigDiff = {
    first_apply: !prev,
    tenant: [],
    roles: {
      added: prev ? [] : next.roles.filter((r) => r.enabled).map((r) => r.key),
      enabled: prev ? next.roles.filter((r) => r.enabled && was.get(r.key) === false).map((r) => r.key) : [],
      disabled: prev ? next.roles.filter((r) => !r.enabled && was.get(r.key)).map((r) => r.key) : [],
      kept_in_use: [],
    },
    permissions: { granted: [], revoked: [] },
    seats: { new: seatsNew, unchanged, removed: prevSeats, existing_users: [] },
    trades: { added: [], enabled: [], disabled: [] },
    settings: [],
    custom_fields: { added: [], changed: [] },
    has_changes: false,
  };
  d.has_changes = !prev || seatsNew.length > 0 || prevSeats.length > 0 || d.roles.enabled.length + d.roles.disabled.length > 0;
  return d;
}

registerMock('staff', 'GET', '/onboarding', (req) => {
  const c = ctx(req);
  if (!c || c === 'forbidden') return deny(c);
  const questions = QUESTIONS.map((q) => ({ ...q, answer: c.answers[q.key] ?? null }));
  return {
    body: {
      status: c.status,
      version: 1,
      groups: GROUP_LABELS.map(([key, label]): Group => ({ key, label, question_keys: QUESTIONS.filter((q) => q.group === key).map((q) => q.key) })),
      questions,
      next_key: QUESTIONS.find((q) => !(q.key in c.answers))?.key ?? null,
      complete: QUESTIONS.every((q) => q.optional || q.key in c.answers),
    },
  };
});

registerMock('staff', 'PUT', '/onboarding/answers/:key', (req) => {
  const c = ctx(req);
  if (!c || c === 'forbidden') return deny(c);
  const key = req.params.key as QuestionKey;
  if (!QUESTIONS.some((q) => q.key === key)) return { status: 404, body: { code: 'not_found', message: 'Unknown question.' } };
  const answer = (req.body as { answer?: unknown })?.answer;
  if (key === 'company') {
    const a = answer as { name?: string; email_domain?: string };
    if (!a?.name?.trim()) return { status: 422, body: { code: 'invalid', message: 'Enter your company name.', field: 'answer.name' } };
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(a.email_domain ?? '')) return { status: 422, body: { code: 'invalid', message: 'Enter a domain like usstair.com.', field: 'answer.email_domain' } };
  }
  (c.answers as Record<string, unknown>)[key] = answer;
  if (c.status === 'not_started') c.status = 'in_progress';
  return { body: { key, answer, status: c.status } };
});

registerMock('staff', 'GET', '/onboarding/preview', (req) => {
  const c = ctx(req);
  if (!c || c === 'forbidden') return deny(c);
  const config = build(c.answers);
  const missing = QUESTIONS.filter((q) => !q.optional && !(q.key in c.answers)).map((q) => q.key);
  const body: Preview = { config, diff: diff(c.applied, config), missing, ready: missing.length === 0 };
  return { body };
});

registerMock('staff', 'POST', '/onboarding/apply', (req) => {
  const c = ctx(req);
  if (!c || c === 'forbidden') return deny(c);
  const config = build(c.answers);
  const d = diff(c.applied, config);
  c.applied = config;
  c.status = 'applied';
  const u = findSeedUser(req.userId);
  if (u?.kind === 'staff') u.onboardingRequired = false;
  return { body: { applied: true, diff: d, invites: { sent: d.seats.new.filter((s) => s.email).map((s) => s.email!), linked: [], failed: [] } } };
});
