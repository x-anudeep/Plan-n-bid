import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../../db/index.js';
import { requirePermission, requireStaff } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errors.js';
import { writeAudit } from './projects.service.js';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

const customerSchema = z
  .object({
    name: z.string().trim().min(1, 'Customer name is required.').max(200),
    email_domain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter a domain like buildco.com.')
      .nullable()
      .optional()
      .or(z.literal('').transform(() => null)),
    persona: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

type Customer = { id: string; name: string; email_domain: string | null; persona: string | null; project_count: number };

/** Customer companies for the New project screen: search and create. */
export const customersRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;

  app.get('/customers', { preHandler: requireStaff() }, async (req) => {
    const { q, limit } = z
      .object({ q: z.string().trim().max(200).optional(), limit: z.coerce.number().int().min(1).max(50).default(20) })
      .parse(req.query);
    return withTenant(db, req.ctx.tenantId, async (tx) => {
      const params: unknown[] = [req.ctx.tenantId, limit];
      const where = q ? `AND (c.name ILIKE $3 OR c.email_domain ILIKE $3)` : '';
      if (q) params.push(`%${escapeLike(q)}%`);
      const { rows } = await tx.query<Customer>(
        `SELECT c.id, c.name, c.email_domain, c.persona,
                (SELECT count(*)::int FROM projects p WHERE p.tenant_id = c.tenant_id AND p.customer_company_id = c.id) AS project_count
           FROM customer_companies c WHERE c.tenant_id = $1 ${where}
          ORDER BY c.name LIMIT $2`,
        params,
      );
      return { items: rows };
    });
  });

  app.post('/customers', { preHandler: [requireStaff(), requirePermission('projects.manage')] }, async (req, reply) => {
    const input = customerSchema.parse(req.body ?? {});
    const created = await withTenant(db, req.ctx.tenantId, async (tx) => {
      const dup = await tx.query(`SELECT 1 FROM customer_companies WHERE tenant_id = $1 AND lower(name) = lower($2)`, [
        req.ctx.tenantId,
        input.name,
      ]);
      if (dup.rows.length) throw new AppError(409, 'duplicate', 'A customer with this name already exists.', 'name');
      const { rows } = await tx.query<Customer>(
        `INSERT INTO customer_companies (tenant_id, name, email_domain, persona) VALUES ($1, $2, $3, $4)
         RETURNING id, name, email_domain, persona, 0 AS project_count`,
        [req.ctx.tenantId, input.name, input.email_domain ?? null, input.persona ?? null],
      );
      await writeAudit(tx, req.ctx, 'customer.create', 'customer_company', rows[0]!.id, null, rows[0]);
      return rows[0]!;
    });
    return reply.status(201).send(created);
  });
};
