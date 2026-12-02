// Error handling. Every error response has the handoff shape `{ code, message, field }`
// with the right status: 401, 403, 404, 409, 422, 429 (and 500 without details).
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export const unauthorized = (msg = 'Please sign in.') => new AppError(401, 'unauthorized', msg);
export const forbidden = (msg = "You don't have permission to do that.") => new AppError(403, 'forbidden', msg);
export const notFound = (what = 'Not found.') => new AppError(404, 'not_found', what);
export const conflict = (msg: string, code = 'conflict', field?: string) => new AppError(409, code, msg, field);
export const invalid = (field: string, message: string, code = 'invalid') => new AppError(422, code, message, field);
export const tooManyRequests = (msg = 'Too many attempts. Wait a minute and try again.') => new AppError(429, 'rate_limited', msg);

/**
 * `spa`: unknown GET pages (not /api, not /health) get the web app's index.html so
 * client-side routes like /team survive a refresh. Needs @fastify/static registered.
 */
export function registerErrorHandler(app: FastifyInstance, opts: { spa?: boolean } = {}) {
  app.setErrorHandler((err: FastifyError | AppError | ZodError, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ code: err.code, message: err.message, field: err.field ?? null });
    }
    if (err instanceof ZodError) {
      const issue = err.issues[0];
      return reply.status(422).send({
        code: 'invalid',
        message: issue?.message ?? 'Invalid input.',
        field: issue?.path.join('.') || null,
      });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    const code =
      (err as FastifyError).code === 'FST_REQ_FILE_TOO_LARGE' ? 'too_large' : status === 429 ? 'rate_limited' : status >= 500 ? 'server_error' : 'bad_request';
    return reply.status(status).send({
      code,
      message: status >= 500 ? 'Something went wrong.' : err.message,
      field: null,
    });
  });
  app.setNotFoundHandler((req, reply) => {
    const page = req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/health');
    if (opts.spa && page) return reply.type('text/html').sendFile('index.html');
    return reply.status(404).send({ code: 'not_found', message: 'Not found.', field: null });
  });
}
