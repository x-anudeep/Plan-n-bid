// STAND-IN for Person A's PR #1 error handler. Shape: { code, message, field }.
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

export const notFound = (what = 'Not found.') => new AppError(404, 'not_found', what);
export const forbidden = (msg = "You don't have permission to do that.") => new AppError(403, 'forbidden', msg);
export const invalid = (field: string, message: string, code = 'invalid') => new AppError(422, code, message, field);

export function registerErrorHandler(app: FastifyInstance) {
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
    const code = (err as FastifyError).code === 'FST_REQ_FILE_TOO_LARGE' ? 'too_large' : status >= 500 ? 'server_error' : 'bad_request';
    return reply.status(status).send({
      code,
      message: status >= 500 ? 'Something went wrong.' : err.message,
      field: null,
    });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ code: 'not_found', message: 'Not found.', field: null }));
}
