import { ApiError, errorFromResponse, networkError } from './errors';
import { getDevUserId } from '../mock/devUser';

export type Portal = 'staff' | 'customer';

export const BASE_URL: Record<Portal, string> = {
  staff: '/api/staff/v1',
  customer: '/api/customer/v1',
};

/** Where a 401 sends the user, per portal. */
export const SIGN_IN_PATH: Record<Portal, string> = {
  staff: '/signin',
  customer: '/customer/signup',
};

type QueryValue = string | number | boolean | null | undefined;
export type Query = Record<string, QueryValue | QueryValue[]>;

export type RequestOptions = {
  query?: Query;
  signal?: AbortSignal;
  /** Default true. Set false for probes such as `GET /me` where 401 just means "signed out". */
  redirectOn401?: boolean;
  headers?: Record<string, string>;
};

export type ClientConfig = {
  mock: boolean;
  fetch: typeof fetch;
  onUnauthorized: (portal: Portal) => void;
};

function defaultOnUnauthorized(portal: Portal) {
  const target = SIGN_IN_PATH[portal];
  const { pathname, search } = window.location;
  if (pathname === target) return;
  window.location.assign(`${target}?next=${encodeURIComponent(pathname + search)}`);
}

const config: ClientConfig = {
  mock: import.meta.env.VITE_MOCK === '1',
  fetch: (...args) => fetch(...args),
  onUnauthorized: defaultOnUnauthorized,
};

/** Override client behaviour (tests, or the router wiring a soft redirect). */
export function configureApiClient(patch: Partial<ClientConfig>) {
  Object.assign(config, patch);
}
export function isMockMode() {
  return config.mock;
}

export function buildQuery(query?: Query): URLSearchParams {
  const qs = new URLSearchParams();
  if (!query) return qs;
  for (const [k, v] of Object.entries(query)) {
    const values = Array.isArray(v) ? v : [v];
    for (const item of values) {
      if (item === undefined || item === null || item === '') continue;
      qs.append(k, String(item));
    }
  }
  return qs;
}

async function send(
  portal: Portal,
  method: string,
  path: string,
  body: unknown,
  opts: RequestOptions = {},
): Promise<Response> {
  const qs = buildQuery(opts.query);
  let res: Response;
  try {
    if (config.mock) {
      const { mockFetch } = await import('../mock/mockServer');
      res = await mockFetch(portal, method, path, qs, body);
    } else {
      const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
      if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
      // Dev-only: Person A's stub auth (PR #1) loads the seeded user named here.
      const devUser = import.meta.env.DEV ? getDevUserId() : null;
      if (devUser) headers['X-Dev-User-Id'] = devUser;
      const url = `${BASE_URL[portal]}${path}${qs.size ? `?${qs}` : ''}`;
      res = await config.fetch(url, {
        method,
        credentials: 'include',
        headers,
        body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
        signal: opts.signal,
      });
    }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw networkError();
  }

  if (!res.ok) {
    const err = await errorFromResponse(res);
    if (err.status === 401 && opts.redirectOn401 !== false) config.onUnauthorized(portal);
    throw err;
  }
  return res;
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(res.status, 'bad_response', 'The server sent a response we could not read.');
  }
}

export type PortalClient = {
  get<T>(path: string, opts?: RequestOptions): Promise<T>;
  post<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T>;
  put<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T>;
  patch<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T>;
  delete<T>(path: string, opts?: RequestOptions): Promise<T>;
  /** Raw response, e.g. for `GET /projects/export` (CSV). */
  raw(method: string, path: string, body?: unknown, opts?: RequestOptions): Promise<Response>;
};

function createPortalClient(portal: Portal): PortalClient {
  return {
    get: (path, opts) => send(portal, 'GET', path, undefined, opts).then(parse),
    post: (path, body, opts) => send(portal, 'POST', path, body, opts).then(parse),
    put: (path, body, opts) => send(portal, 'PUT', path, body, opts).then(parse),
    patch: (path, body, opts) => send(portal, 'PATCH', path, body, opts).then(parse),
    delete: (path, opts) => send(portal, 'DELETE', path, undefined, opts).then(parse),
    raw: (method, path, body, opts) => send(portal, method, path, body, opts),
  } as PortalClient;
}

/** `apiClient.staff` → `/api/staff/v1`, `apiClient.customer` → `/api/customer/v1`. */
export const apiClient = {
  staff: createPortalClient('staff'),
  customer: createPortalClient('customer'),
};
