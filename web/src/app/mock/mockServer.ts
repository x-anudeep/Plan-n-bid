import type { Portal } from '../api/client';
import { getDevUserId, setDevUserId } from './devUser';
import { customerMe, findSeedUser, staffMe } from './seed';

/**
 * Mock mode (`VITE_MOCK=1`): answers API calls in the browser.
 *
 * Data comes from `handoff/{staff,customer}/docs/sample-data.json` when the
 * handoff is in the repo. Features add their own handlers with `registerMock`
 * (e.g. projects registers `GET /projects`). Anything unhandled falls back to
 * the sample-data key named after the path (`GET /projects` → `sample.projects`).
 */

export type MockRequest = {
  portal: Portal;
  method: string;
  path: string; // without the /api/<portal>/v1 prefix, e.g. "/projects/123"
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  /** The signed-in seeded user id, or null. */
  userId: string | null;
};
export type MockResult = { status?: number; body?: unknown; headers?: Record<string, string> } | undefined;
export type MockHandler = (req: MockRequest) => MockResult | Promise<MockResult>;

type Route = { portal: Portal; method: string; pattern: RegExp; keys: string[]; handler: MockHandler };
const routes: Route[] = [];

function compile(path: string) {
  const keys: string[] = [];
  const src = path.replace(/\/:([A-Za-z_]+)/g, (_m, k: string) => {
    keys.push(k);
    return '/([^/]+)';
  });
  return { pattern: new RegExp(`^${src}/?$`), keys };
}

/** Register a mock handler, e.g. `registerMock('staff', 'GET', '/projects/:id', fn)`. Later registrations win. */
export function registerMock(portal: Portal, method: string, path: string, handler: MockHandler) {
  routes.unshift({ portal, method: method.toUpperCase(), ...compile(path), handler });
}

// ---- sample data ----------------------------------------------------------

const sampleFiles = import.meta.glob<Record<string, unknown>>('../../../../handoff/*/docs/sample-data.json', {
  eager: true,
  import: 'default',
});

export const sampleData: Record<Portal, Record<string, unknown>> = { staff: {}, customer: {} };
for (const [file, data] of Object.entries(sampleFiles)) {
  const m = file.match(/handoff\/(staff|customer)\/docs\/sample-data\.json$/);
  if (m && data && typeof data === 'object') sampleData[m[1] as Portal] = data;
}

export function hasSampleData(portal: Portal) {
  return Object.keys(sampleData[portal]).length > 0;
}

// ---- built-in handlers ----------------------------------------------------

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  // A string body with its own content-type (e.g. text/csv) is sent as-is.
  if (typeof body === 'string' && headers['content-type']) return new Response(body, { status, headers });
  return new Response(body === undefined || status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const unauthorized = { status: 401, body: { code: 'unauthorized', message: 'Please sign in.' } };

registerMock('staff', 'GET', '/me', ({ userId }) => {
  const u = findSeedUser(userId);
  if (!u || u.kind !== 'staff') return unauthorized;
  return { body: staffMe(u) };
});

registerMock('customer', 'GET', '/me', ({ userId }) => {
  const u = findSeedUser(userId);
  if (!u || u.kind !== 'customer') return unauthorized;
  return { body: customerMe(u) };
});

for (const portal of ['staff', 'customer'] as const) {
  registerMock(portal, 'POST', '/auth/logout', () => {
    setDevUserId(null);
    return { status: 204 };
  });
}

// ---- dispatcher -----------------------------------------------------------

let latencyMs = 120;
/** Tests set this to 0. */
export function setMockLatency(ms: number) {
  latencyMs = ms;
}

function fallback(req: MockRequest): MockResult {
  if (req.method !== 'GET') return undefined;
  const segs = req.path.split('/').filter(Boolean);
  const data = sampleData[req.portal];
  // `/projects` → data.projects; `/projects/export` → data["projects/export"] or data.projects_export
  const keys = [segs.join('/'), segs.join('_'), segs[segs.length - 1] ?? ''];
  for (const k of keys) if (k && k in data) return { body: data[k] };
  return undefined;
}

export async function mockFetch(
  portal: Portal,
  method: string,
  path: string,
  query: URLSearchParams,
  body: unknown,
): Promise<Response> {
  if (latencyMs) await new Promise((r) => setTimeout(r, latencyMs));
  const m = method.toUpperCase();
  const userId = getDevUserId();
  for (const r of routes) {
    if (r.portal !== portal || r.method !== m) continue;
    const match = path.match(r.pattern);
    if (!match) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(match[i + 1]!)]));
    const res = await r.handler({ portal, method: m, path, params, query, body, userId });
    if (res === undefined) continue;
    return json(res.status ?? 200, res.body, res.headers);
  }
  const fb = fallback({ portal, method: m, path, params: {}, query, body, userId });
  if (fb) return json(fb.status ?? 200, fb.body);
  return json(404, { code: 'not_found', message: `Mock: no handler for ${m} ${path}` });
}
