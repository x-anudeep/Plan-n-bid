/**
 * Every API error has the handoff shape `{ code, message, field }`.
 * The client turns it into an ApiError so screens can show `message`
 * and put it next to `field` in forms.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;

  constructor(status: number, code: string, message: string, field?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.field = field ?? undefined;
  }

  get isUnauthorized() {
    return this.status === 401;
  }
  get isForbidden() {
    return this.status === 403;
  }
  get isNotFound() {
    return this.status === 404;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

const FALLBACK: Record<number, [string, string]> = {
  400: ['bad_request', 'The request was not valid.'],
  401: ['unauthorized', 'Please sign in.'],
  403: ['forbidden', "You don't have permission to do that."],
  404: ['not_found', 'Not found.'],
  409: ['conflict', 'Someone else changed this. Reload and try again.'],
  413: ['too_large', 'That file is too large.'],
  422: ['invalid', 'Some fields need attention.'],
  429: ['rate_limited', 'Too many attempts. Wait a minute and try again.'],
};

/** Build an ApiError from a non-OK response, using the `{ code, message, field }` body when present. */
export async function errorFromResponse(res: Response): Promise<ApiError> {
  let body: unknown;
  try {
    const text = await res.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const [fbCode, fbMessage] = FALLBACK[res.status] ?? [
    res.status >= 500 ? 'server_error' : `http_${res.status}`,
    res.status >= 500 ? 'Something went wrong on our side. Try again.' : 'Request failed.',
  ];
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    // Accept `{ code, message, field }` and a wrapped `{ error: { ... } }`.
    const e = (b.error && typeof b.error === 'object' ? b.error : b) as Record<string, unknown>;
    return new ApiError(
      res.status,
      typeof e.code === 'string' ? e.code : fbCode,
      typeof e.message === 'string' ? e.message : fbMessage,
      typeof e.field === 'string' ? e.field : undefined,
    );
  }
  return new ApiError(res.status, fbCode, fbMessage);
}

/** A network failure (server down, offline) as an ApiError with status 0. */
export function networkError(): ApiError {
  return new ApiError(0, 'network_error', "Can't reach the server. Check your connection and try again.");
}
