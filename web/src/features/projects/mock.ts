/**
 * Mock-mode (VITE_MOCK=1) handlers for the projects endpoints. Same rules as the
 * backend: tenant scoping, visibility without projects.manage, assignable estimators.
 * Uses handoff sample data's `projects` when present, otherwise a small fixture.
 */
import { registerMock, sampleData, type MockRequest } from '../../app/mock/mockServer';
import { findSeedUser, SEED_USERS, type SeedStaff } from '../../app/mock/seed';
import { permissionsForRoles } from '../../app/permissions';
import { STAGES, type Customer, type Project, type Stage } from './api';

const T1 = '00000000-0000-4000-a000-000000000001';
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();

type Row = Project & { tenant_id: string };

const customers: (Customer & { tenant_id: string })[] = [
  { id: '00000000-0000-4000-d000-000000000001', tenant_id: T1, name: 'BuildCo General Contractors', email_domain: 'buildco.test', persona: 'gc', project_count: 3 },
  { id: '00000000-0000-4000-d000-000000000002', tenant_id: T1, name: 'Steelworks Erectors', email_domain: 'steelworks.test', persona: 'erector', project_count: 2 },
  { id: '00000000-0000-4000-d000-000000000003', tenant_id: T1, name: 'Harbor Architects', email_domain: 'harbor.test', persona: 'architect', project_count: 2 },
];

const user = (id: string | null) => SEED_USERS.find((u) => u.id === id);
const ref = (id: string | null) => {
  const u = user(id);
  return u ? { id: u.id, name: u.name } : null;
};
const cust = (id: string | null) => {
  const c = customers.find((x) => x.id === id);
  return c ? { id: c.id, name: c.name } : null;
};

function make(
  n: number,
  number: string,
  name: string,
  customerId: string,
  dueDays: number,
  trade: string,
  stage: Stage,
  estimatorId: string | null,
  value: number | null,
  estimate: boolean,
  open: number,
  next: string,
): Row {
  return {
    id: `00000000-0000-4000-e000-00000000000${n}`,
    tenant_id: T1,
    number,
    name,
    customer: cust(customerId),
    customer_company_id: customerId,
    contact_name: 'Jordan Lee',
    contact_email: 'jordan@buildco.test',
    job_site: 'Phoenix, AZ',
    due_at: at(dueDays),
    trade,
    price_scope: [],
    delegated_design: false,
    restricted: 'no',
    source: 'portal',
    stage,
    estimator_id: estimatorId,
    estimator: ref(estimatorId),
    received_at: at(-n),
    value,
    value_is_estimate: estimate,
    open_items: open,
    next_step: next,
    custom_fields: {},
    created_at: at(-n),
    updated_at: stage === 'awarded' ? at(-5) : at(0),
  };
}

const EVAN = '00000000-0000-4000-b000-000000000004';
const ERIN = '00000000-0000-4000-b000-000000000005';
const PRIYA = '00000000-0000-4000-b000-000000000003';
const [C1, C2, C3] = customers.map((c) => c.id) as [string, string, string];

const fixture: Row[] = [
  make(1, 'B-2611', 'Riverside Medical Center — Stair 3', C1, 3, 'stairs', 'new', null, null, false, 0, 'Assign an estimator'),
  make(2, 'B-2612', 'Mesa Library Railings', C3, 10, 'railings', 'new', null, 180000, true, 0, 'Assign an estimator'),
  make(3, 'B-2605', 'Tempe Parking Garage Stairs', C2, 5, 'stairs', 'takeoff', EVAN, null, false, 2, 'Finish takeoff'),
  make(4, 'B-2598', 'Scottsdale Office Ladders', C1, 14, 'ladders', 'estimate', ERIN, 42000, true, 1, 'Price misc metals'),
  make(5, 'B-2590', 'Chandler High School Stairs', C1, -2, 'stairs', 'quotation_sent', EVAN, 265000, false, 0, 'Waiting on customer'),
  make(6, 'B-2575', 'Gilbert Warehouse Mezzanine', C2, -12, 'misc_metals', 'awarded', PRIYA, 98000, false, 0, 'Hand off to PM'),
  make(7, 'B-2581', 'Glendale Clinic Windows', C3, 2, 'windows', 'revision_requested', ERIN, 61000, false, 3, 'Revise quotation'),
];

function initialRows(): Row[] {
  const sample = sampleData.staff.projects;
  if (Array.isArray(sample) && sample.length) {
    return (sample as Partial<Project>[]).map((p, i) => ({ ...fixture[i % fixture.length]!, ...p, tenant_id: T1 }) as Row);
  }
  return fixture.map((r) => ({ ...r }));
}

let rows: Row[] = initialRows();
/** Tests: reset the in-memory store. */
export function resetProjectsMock() {
  rows = initialRows();
}

// ---- helpers ------------------------------------------------------------------

function ctx(req: MockRequest) {
  const u = findSeedUser(req.userId);
  if (!u || u.kind !== 'staff') return null;
  return { user: u, tenantId: u.tenantId, perms: permissionsForRoles(u.roles) };
}
const unauthorized = { status: 401, body: { code: 'unauthorized', message: 'Please sign in.' } };
const forbidden = { status: 403, body: { code: 'forbidden', message: "You don't have permission to do that." } };
const notFound = { status: 404, body: { code: 'not_found', message: 'Project not found.' } };
const OPEN: Stage[] = ['new', 'takeoff', 'estimate', 'quotation_sent', 'revision_requested'];

function visible(c: NonNullable<ReturnType<typeof ctx>>) {
  return rows.filter((r) => r.tenant_id === c.tenantId && (c.perms.includes('projects.manage') || r.estimator_id === c.user.id));
}

function assignable(tenantId: string) {
  return SEED_USERS.filter(
    (u): u is SeedStaff => u.kind === 'staff' && u.tenantId === tenantId && u.roles.some((r) => r === 'estimator' || r === 'pm'),
  ).map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    roles: u.roles,
    open_count: rows.filter((r) => r.estimator_id === u.id && OPEN.includes(r.stage)).length,
  }));
}

const strip = ({ tenant_id: _t, ...p }: Row): Project => p;

function filter(req: MockRequest, c: NonNullable<ReturnType<typeof ctx>>, includeStage = true) {
  const q = (req.query.get('q') ?? '').trim().toLowerCase();
  const stages = req.query.getAll('stage').flatMap((s) => s.split(',')).filter(Boolean);
  const est = req.query.get('estimator');
  return visible(c)
    .filter((r) => !q || [r.number, r.name, r.customer?.name ?? ''].some((s) => s.toLowerCase().includes(q)))
    .filter((r) => !est || (est === 'me' ? r.estimator_id === c.user.id : est === 'unassigned' ? !r.estimator_id : r.estimator_id === est))
    .filter((r) => !includeStage || !stages.length || stages.includes(r.stage))
    .sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999') || a.id.localeCompare(b.id));
}

// ---- handlers -----------------------------------------------------------------

registerMock('staff', 'GET', '/projects', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  const all = filter(req, c);
  const limit = Math.min(Number(req.query.get('limit') ?? 25) || 25, 100);
  const offset = Number(req.query.get('cursor') ?? 0) || 0;
  const items = all.slice(offset, offset + limit).map(strip);
  const next = offset + limit < all.length ? String(offset + limit) : null;
  const body: Record<string, unknown> = { items, next_cursor: next };
  if (!req.query.get('cursor')) {
    const base = filter(req, c, false);
    body.counts = {
      total: base.length,
      unassigned: base.filter((r) => !r.estimator_id).length,
      by_stage: Object.fromEntries(STAGES.map((s) => [s, base.filter((r) => r.stage === s).length])),
    };
  }
  return { body };
});

registerMock('staff', 'GET', '/projects/export', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  const lines = ['Number,Project,Customer,Stage,Estimator', ...filter(req, c).map((r) => [r.number, r.name, r.customer?.name ?? '', r.stage, r.estimator?.name ?? 'Unassigned'].map((v) => `"${v.replace(/"/g, '""')}"`).join(','))];
  return { body: lines.join('\r\n'), headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="projects-mock.csv"' } };
});

registerMock('staff', 'GET', '/projects/:id', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  const p = visible(c).find((r) => r.id === req.params.id);
  return p ? { body: strip(p) } : notFound;
});

registerMock('staff', 'PATCH', '/projects/:id', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  if (!c.perms.includes('projects.manage')) return forbidden;
  const p = rows.find((r) => r.id === req.params.id && r.tenant_id === c.tenantId);
  if (!p) return notFound;
  const body = (req.body ?? {}) as Partial<Project>;
  if (body.estimator_id !== undefined && body.estimator_id !== null && !assignable(c.tenantId).some((e) => e.id === body.estimator_id)) {
    return { status: 422, body: { code: 'invalid_estimator', message: 'Pick an active estimator or project manager from your company.', field: 'estimator_id' } };
  }
  Object.assign(p, body, { updated_at: new Date().toISOString() });
  if ('estimator_id' in body) p.estimator = ref(p.estimator_id);
  if ('customer_company_id' in body) p.customer = cust(p.customer_company_id);
  return { body: strip(p) };
});

registerMock('staff', 'POST', '/projects', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  if (!c.perms.includes('projects.manage')) return forbidden;
  const body = (req.body ?? {}) as Partial<Project>;
  if (!body.name?.trim()) return { status: 422, body: { code: 'invalid', message: 'Project name is required.', field: 'name' } };
  const max = Math.max(1000, ...rows.filter((r) => r.tenant_id === c.tenantId).map((r) => Number(/^B-(\d+)$/.exec(r.number)?.[1] ?? 0)));
  const p: Row = {
    ...fixture[0]!,
    contact_name: null,
    contact_email: null,
    job_site: null,
    due_at: null,
    trade: null,
    next_step: body.estimator_id ? 'Start takeoff' : 'Assign an estimator',
    ...body,
    id: crypto.randomUUID(),
    tenant_id: c.tenantId,
    number: `B-${max + 1}`,
    stage: 'new',
    source: 'staff',
    estimator: ref(body.estimator_id ?? null),
    estimator_id: body.estimator_id ?? null,
    customer: cust(body.customer_company_id ?? null),
    customer_company_id: body.customer_company_id ?? null,
    value: null,
    open_items: 0,
    received_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } as Row;
  rows.push(p);
  return { status: 201, body: strip(p) };
});

// Registered after /projects/:id: later registrations match first.
// Mirrors api GET /projects/options with defaults (as before onboarding) plus one example field.
registerMock('staff', 'GET', '/projects/options', (req) => {
  if (!ctx(req)) return unauthorized;
  const common = ['Fabricate', 'Install', 'Delivery', 'Engineering', 'Galvanizing', 'Paint'];
  const trades = [
    { key: 'stairs', label: 'Stairs' },
    { key: 'railings', label: 'Railings' },
    { key: 'windows', label: 'Windows' },
    { key: 'ladders', label: 'Ladders' },
    { key: 'misc_metals', label: 'Misc metals' },
  ];
  return {
    body: {
      trades,
      price_scope_options: Object.fromEntries(trades.map((t) => [t.key, common])),
      custom_fields: [{ key: 'wage_type', label: 'Wage type', type: 'select', options: ['Prevailing', 'Open shop'], required: false }],
      customer_personas: ['gc', 'erector', 'owner', 'architect_engineer', 'other'],
      upload_limit_mb: 50,
    },
  };
});

registerMock('staff', 'GET', '/home', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  const v = visible(c);
  const manage = c.perms.includes('projects.manage');
  const now = Date.now();
  const sum = (xs: Row[]) => xs.reduce((s, r) => s + (r.value ?? 0), 0);
  const quoted = v.filter((r) => r.stage === 'quotation_sent');
  const accepted = v.filter((r) => r.stage === 'awarded' && Date.parse(r.updated_at) > now - 30 * DAY);
  return {
    body: {
      counts: {
        new_unassigned: v.filter((r) => r.stage === 'new' && !r.estimator_id).length,
        due_this_week: v.filter((r) => r.due_at && Date.parse(r.due_at) >= now - DAY / 2 && Date.parse(r.due_at) < now + 7 * DAY && !['awarded', 'lost'].includes(r.stage)).length,
        waiting_on_customer: quoted.length,
        quoted_awaiting_value: sum(quoted),
        accepted_30d_count: accepted.length,
        accepted_30d_value: sum(accepted),
      },
      assign: manage ? v.filter((r) => r.stage === 'new' && !r.estimator_id).map(strip) : [],
      estimators: manage ? assignable(c.tenantId) : [],
    },
  };
});

registerMock('staff', 'GET', '/estimators', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  if (!c.perms.includes('projects.manage')) return forbidden;
  return { body: assignable(c.tenantId) };
});

registerMock('staff', 'GET', '/customers', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  const q = (req.query.get('q') ?? '').toLowerCase();
  const items = customers
    .filter((x) => x.tenant_id === c.tenantId && (!q || x.name.toLowerCase().includes(q)))
    .map(({ tenant_id: _t, ...x }) => x);
  return { body: { items } };
});

registerMock('staff', 'POST', '/customers', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  if (!c.perms.includes('projects.manage')) return forbidden;
  const body = req.body as { name?: string; email_domain?: string | null; persona?: string | null };
  if (!body?.name?.trim()) return { status: 422, body: { code: 'invalid', message: 'Customer name is required.', field: 'name' } };
  if (customers.some((x) => x.tenant_id === c.tenantId && x.name.toLowerCase() === body.name!.trim().toLowerCase())) {
    return { status: 409, body: { code: 'duplicate', message: 'A customer with this name already exists.', field: 'name' } };
  }
  const created = { id: crypto.randomUUID(), tenant_id: c.tenantId, name: body.name.trim(), email_domain: body.email_domain ?? null, persona: body.persona ?? null, project_count: 0 };
  customers.push(created);
  const { tenant_id: _t, ...out } = created;
  return { status: 201, body: out };
});

registerMock('staff', 'POST', '/projects/:id/files', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  const file = req.body instanceof FormData ? (req.body.get('file') as File | null) : null;
  return {
    status: 201,
    body: { id: crypto.randomUUID(), kind: 'drawings', file_name: file?.name ?? 'file', size_bytes: file?.size ?? 0, version: 1, status: 'uploaded', created_at: new Date().toISOString() },
  };
});

registerMock('staff', 'POST', '/projects/:id/notify-customer', (req) => {
  const c = ctx(req);
  if (!c) return unauthorized;
  const p = visible(c).find((r) => r.id === req.params.id);
  if (!p) return notFound;
  if (!p.contact_email) return { status: 422, body: { code: 'no_contact', message: 'Add a contact email to the project first.', field: 'contact_email' } };
  return { body: { sent: true, to: p.contact_email } };
});
