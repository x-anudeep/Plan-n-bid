import type { FastifyPluginAsync } from 'fastify';
import { withTenant } from '../../db/index.js';
import { requirePermission, requireStaff } from '../../middleware/auth.js';
import { notFound } from '../../middleware/errors.js';
import { getHome, listEstimators } from './home.service.js';
import { createProject } from './create.service.js';
import { projectsCsv } from './export.js';
import { projectOptions } from './options.service.js';
import { createProjectSchema, projectInputSchema } from './project.dto.js';
import { getVisibleProject, updateProject } from './projects.service.js';
import { countProjects, filtersSchema, searchProjects } from './search.js';

/** Staff projects routes, mounted under /api/staff/v1. */
export const projectsRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;

  // GET /home: counts, "Assign new projects", each estimator's open count.
  app.get('/home', { preHandler: requireStaff() }, async (req) => withTenant(db, req.ctx.tenantId, (tx) => getHome(tx, req.ctx)));

  // GET /estimators: who can be assigned, with open counts (Assign… dropdowns, estimator filter).
  app.get('/estimators', { preHandler: [requireStaff(), requirePermission('projects.manage')] }, async (req) =>
    withTenant(db, req.ctx.tenantId, (tx) => listEstimators(tx, req.ctx)),
  );

  // GET /projects?q&stage&estimator&cursor&limit
  app.get('/projects', { preHandler: requireStaff() }, async (req) => {
    const filters = filtersSchema.parse(req.query);
    return withTenant(db, req.ctx.tenantId, async (tx) => {
      const page = await searchProjects(tx, req.ctx, filters);
      // Counts only on the first page (they don't change while paging).
      return filters.cursor ? page : { ...page, counts: await countProjects(tx, req.ctx, filters) };
    });
  });

  // GET /projects/options: trades, price scope, custom fields, customer types from onboarding.
  app.get('/projects/options', { preHandler: requireStaff() }, async (req) =>
    withTenant(db, req.ctx.tenantId, (tx) => projectOptions(tx, req.ctx)),
  );

  // GET /projects/export: CSV with the same filters and visibility as the list (no paging).
  app.get('/projects/export', { preHandler: requireStaff() }, async (req, reply) => {
    const filters = { ...filtersSchema.parse(req.query), cursor: undefined, limit: undefined };
    const { items } = await withTenant(db, req.ctx.tenantId, (tx) => searchProjects(tx, req.ctx, filters, { unlimited: true }));
    const date = new Date().toISOString().slice(0, 10);
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="projects-${date}.csv"`)
      .send(projectsCsv(items));
  });

  // POST /projects: number generated per tenant (B-####).
  app.post('/projects', { preHandler: [requireStaff(), requirePermission('projects.manage')] }, async (req, reply) => {
    const input = createProjectSchema.parse(req.body ?? {});
    const p = await withTenant(db, req.ctx.tenantId, (tx) => createProject(tx, req.ctx, input));
    return reply.status(201).send(p);
  });

  app.get<{ Params: { id: string } }>('/projects/:id', { preHandler: requireStaff() }, async (req) => {
    const p = await withTenant(db, req.ctx.tenantId, (tx) => getVisibleProject(tx, req.ctx, req.params.id));
    if (!p) throw notFound('Project not found.');
    return p;
  });

  // PATCH /projects/{id}: assign (estimator_id; null unassigns) and edit ProjectInput fields.
  app.patch<{ Params: { id: string } }>(
    '/projects/:id',
    { preHandler: [requireStaff(), requirePermission('projects.manage')] },
    async (req) => {
      const input = projectInputSchema.parse(req.body ?? {});
      const p = await withTenant(db, req.ctx.tenantId, (tx) => updateProject(tx, req.ctx, req.params.id, input));
      if (!p) throw notFound('Project not found.');
      return p;
    },
  );
};
