// Fastify app. Staff routes live under /api/staff/v1, customer routes under
// /api/customer/v1 (README §3). Person B's modules go in `staffModules`.
import Fastify, { type FastifyPluginAsync, type FastifyRequest } from 'fastify';
import { loadConfig, type Config } from './config.js';
import type { Db } from './db/index.js';
import { registerErrorHandler } from './middleware/errors.js';
import type { CreateInvite } from './modules/team/invites.service.js';
import { makeCreateInvite } from './modules/team/invites.service.js';
import { customerMeRoutes, staffMeRoutes } from './modules/auth/me.routes.js';
import { staffAuthRoutes } from './modules/auth/staff-auth.routes.js';
import { teamRoutes } from './modules/team/team.routes.js';
import { projectsModule } from './modules/projects/index.js';
import { onboardingModule } from './modules/onboarding/index.js';
import { customerAuthRoutes } from './modules/customer-auth/customer-auth.routes.js';
import { createRateLimiter, type RateLimiter } from './middleware/rateLimit.js';

export type AppDeps = { db: Db; createInvite?: CreateInvite; uploadDir?: string; config?: Partial<Config> };

declare module 'fastify' {
  interface FastifyInstance {
    deps: Required<Omit<AppDeps, 'config'>>;
    rateLimiter: RateLimiter;
  }
}

/** Person B's staff modules, mounted under /api/staff/v1. */
export const staffModules: FastifyPluginAsync[] = [projectsModule, onboardingModule];

/** Request log line without query strings (tokens) or auth headers. */
function logReq(req: FastifyRequest) {
  return { method: req.method, url: req.url.split('?')[0], remoteAddress: req.ip };
}

export async function buildApp(deps: AppDeps) {
  const config: Config = { ...loadConfig(), ...deps.config };
  if (config.nodeEnv === 'production' && config.devAuth) {
    throw new Error('Refusing to start: dev auth (X-Dev-User-Id) cannot be enabled in production.');
  }

  const app = Fastify({
    trustProxy: true,
    logger:
      config.nodeEnv === 'test' || process.env.NODE_ENV === 'test'
        ? false
        : {
            level: 'info',
            serializers: { req: logReq as never },
            redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-dev-user-id"]', 'res.headers["set-cookie"]'],
          },
  });
  const full: Required<Omit<AppDeps, 'config'>> = {
    db: deps.db,
    createInvite: deps.createInvite ?? makeCreateInvite(deps.db, config.appUrl),
    uploadDir: deps.uploadDir ?? config.uploadDir,
  };
  app.decorate('db', deps.db);
  app.decorate('config', config);
  app.decorate('deps', full);
  app.decorate('rateLimiter', createRateLimiter());
  app.decorateRequest('ctx', null as never);
  registerErrorHandler(app);

  app.get('/health', async () => {
    await deps.db.query('SELECT 1');
    return { ok: true };
  });

  await app.register(
    async (staff) => {
      await staff.register(staffAuthRoutes);
      await staff.register(staffMeRoutes);
      await staff.register(teamRoutes);
      for (const mod of staffModules) await staff.register(mod);
    },
    { prefix: '/api/staff/v1' },
  );

  await app.register(
    async (customer) => {
      await customer.register(customerAuthRoutes);
      await customer.register(customerMeRoutes);
    },
    { prefix: '/api/customer/v1' },
  );

  return app;
}
