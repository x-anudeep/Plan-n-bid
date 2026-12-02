// STAND-IN for Person A's PR #1 server. When a/foundation merges, keep A's server.ts and
// register Person B's modules there (see `staffModules` below).
import Fastify, { type FastifyPluginAsync } from 'fastify';
import type { Db } from './db/index.js';
import { registerErrorHandler } from './middleware/errors.js';
import { requireStaff } from './middleware/auth.js';
import type { CreateInvite } from './modules/team/invites.service.js';
import { makeCreateInvite } from './modules/team/invites.service.js';
import { projectsModule } from './modules/projects/index.js';
import { onboardingModule } from './modules/onboarding/index.js';

export type AppDeps = { db: Db; createInvite?: CreateInvite; uploadDir?: string };

declare module 'fastify' {
  interface FastifyInstance {
    deps: Required<AppDeps>;
  }
}

/** Person B's staff modules, mounted under /api/staff/v1. */
export const staffModules: FastifyPluginAsync[] = [projectsModule, onboardingModule];

export async function buildApp(deps: AppDeps) {
  const app = Fastify({ logger: process.env.NODE_ENV === 'test' ? false : { level: 'info' } });
  const full: Required<AppDeps> = {
    db: deps.db,
    createInvite: deps.createInvite ?? makeCreateInvite(deps.db),
    uploadDir: deps.uploadDir ?? process.env.UPLOAD_DIR ?? '.data/uploads',
  };
  app.decorate('db', deps.db);
  app.decorate('deps', full);
  app.decorateRequest('ctx', null as never);
  registerErrorHandler(app);

  await app.register(
    async (staff) => {
      // Stand-in `GET /me` (A's PR #3 provides the real one).
      staff.get('/me', { preHandler: requireStaff() }, async (req) => {
        const { rows } = await deps.db.query<Record<string, unknown>>(
          `SELECT u.id, u.name, u.email, t.id AS tenant_id, t.name AS tenant_name, t.slug, t.onboarding_status
             FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1 AND u.tenant_id = $2`,
          [req.ctx.userId, req.ctx.tenantId],
        );
        const r = rows[0]!;
        const isAdmin = req.ctx.roles.includes('admin');
        return {
          user: { id: r.id, name: r.name, email: r.email },
          tenant: { id: r.tenant_id, name: r.tenant_name, slug: r.slug },
          roles: req.ctx.roles,
          permissions: req.ctx.permissions,
          portal: isAdmin ? 'admin' : 'staff',
          onboarding_required: isAdmin && r.onboarding_status !== 'applied',
        };
      });
      staff.post('/auth/logout', async (_req, reply) => reply.status(204).send());
      for (const mod of staffModules) await staff.register(mod);
    },
    { prefix: '/api/staff/v1' },
  );

  return app;
}
