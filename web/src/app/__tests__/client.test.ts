import type { Mock } from 'vitest';
import { apiClient, buildQuery, configureApiClient, type Portal } from '../api/client';
import { ApiError } from '../api/errors';

function respond(status: number, body?: unknown, type = 'application/json') {
  return new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': type },
  });
}

/** Awaits a call that must fail and returns its ApiError. */
function failOf(p: Promise<unknown>): Promise<ApiError> {
  return p.then(
    () => {
      throw new Error('expected the call to fail');
    },
    (e: ApiError) => e,
  );
}

describe('API client', () => {
  let fetchMock: Mock<typeof fetch>;
  let onUnauthorized: Mock<(portal: Portal) => void>;

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
    onUnauthorized = vi.fn<(portal: Portal) => void>();
    configureApiClient({ mock: false, fetch: fetchMock, onUnauthorized });
  });

  it('uses the staff and customer base URLs, sends cookies and JSON', async () => {
    fetchMock.mockImplementation(async () => respond(200, { ok: true }));
    await apiClient.staff.patch('/projects/p1', { estimator_id: 'u2' });
    await apiClient.customer.get('/me');

    const [url1, init1] = fetchMock.mock.calls[0]! as [string, RequestInit & { headers: Record<string, string>; body: string }];
    expect(url1).toBe('/api/staff/v1/projects/p1');
    expect(init1.method).toBe('PATCH');
    expect(init1.credentials).toBe('include');
    expect(init1.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init1.body)).toEqual({ estimator_id: 'u2' });

    expect(fetchMock.mock.calls[1]![0]).toBe('/api/customer/v1/me');
  });

  it('builds query strings and drops empty values', async () => {
    fetchMock.mockResolvedValue(respond(200, []));
    await apiClient.staff.get('/projects', { query: { q: 'b-26', stage: ['new', 'takeoff'], estimator: '', cursor: undefined, limit: 25 } });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/staff/v1/projects?q=b-26&stage=new&stage=takeoff&limit=25');
    expect(buildQuery({ a: null }).size).toBe(0);
  });

  it('maps { code, message, field } to a typed ApiError', async () => {
    fetchMock.mockResolvedValue(respond(422, { code: 'invalid_estimator', message: 'Pick an active estimator.', field: 'estimator_id' }));
    const err = await failOf(apiClient.staff.patch('/projects/p1', { estimator_id: 'x' }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'invalid_estimator', message: 'Pick an active estimator.', field: 'estimator_id' });
  });

  it('maps 403 and 404 with flags', async () => {
    fetchMock.mockResolvedValueOnce(respond(403, { code: 'forbidden', message: 'No.' }));
    fetchMock.mockResolvedValueOnce(respond(404, { code: 'not_found', message: 'Project not found.' }));
    const e403 = await failOf(apiClient.staff.get('/team'));
    const e404 = await failOf(apiClient.staff.get('/projects/x'));
    expect(e403.isForbidden).toBe(true);
    expect(e404.isNotFound).toBe(true);
    expect(e404.message).toBe('Project not found.');
  });

  it('falls back to a readable error when the body is not JSON', async () => {
    fetchMock.mockResolvedValue(respond(502, '<html>Bad gateway</html>', 'text/html'));
    const err = await failOf(apiClient.staff.get('/home'));
    expect(err).toMatchObject({ status: 502, code: 'server_error' });
    expect(err.field).toBeUndefined();
  });

  it('maps a network failure to status 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await failOf(apiClient.staff.get('/home'));
    expect(err).toMatchObject({ status: 0, code: 'network_error' });
  });

  it('401 → redirect to the right sign-in page', async () => {
    fetchMock.mockResolvedValue(respond(401, { code: 'unauthorized', message: 'Sign in.' }));
    await expect(apiClient.staff.get('/projects')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledWith('staff');
    await expect(apiClient.customer.get('/projects')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenLastCalledWith('customer');
  });

  it('401 with redirectOn401: false does not redirect', async () => {
    fetchMock.mockResolvedValue(respond(401, { code: 'unauthorized', message: 'Sign in.' }));
    await expect(apiClient.staff.get('/me', { redirectOn401: false })).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('returns undefined for 204', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiClient.staff.post('/auth/logout')).resolves.toBeUndefined();
  });
});
