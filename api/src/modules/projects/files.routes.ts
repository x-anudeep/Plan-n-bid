import { randomUUID } from 'node:crypto';
import multipart from '@fastify/multipart';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../../db/index.js';
import { requireStaff } from '../../middleware/auth.js';
import { AppError, notFound } from '../../middleware/errors.js';
import { sendEmail } from '../../lib/email.js';
import { getVisibleProject, writeActivity, writeAudit } from './projects.service.js';
import { deleteStoredFile, storageKey, storeFile } from './storage.js';

const DEFAULT_UPLOAD_LIMIT_MB = 50;
const KINDS = ['drawings', 'spec', 'addendum', 'other'] as const;

type FileRow = { id: string; kind: string; file_name: string; size_bytes: number; version: number; status: string; created_at: Date };
const toFile = (f: FileRow) => ({ ...f, size_bytes: Number(f.size_bytes), created_at: new Date(f.created_at).toISOString() });

/** Project files (metadata in project_files, bytes via storeFile) and "let the customer know". */
export const filesRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;
  const root = app.deps.uploadDir;
  await app.register(multipart, { limits: { files: 1, fields: 10 } });

  async function uploadLimitBytes(tenantId: string) {
    const { rows } = await db.query<{ mb: string | null }>(`SELECT settings->>'upload_limit_mb' AS mb FROM tenants WHERE id = $1`, [
      tenantId,
    ]);
    const mb = Number(rows[0]?.mb);
    return (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_UPLOAD_LIMIT_MB) * 1024 * 1024;
  }

  app.get<{ Params: { id: string } }>('/projects/:id/files', { preHandler: requireStaff() }, async (req) =>
    withTenant(db, req.ctx.tenantId, async (tx) => {
      if (!(await getVisibleProject(tx, req.ctx, req.params.id))) throw notFound('Project not found.');
      const { rows } = await tx.query<FileRow>(
        `SELECT id, kind, file_name, size_bytes, version, status, created_at FROM project_files
          WHERE tenant_id = $1 AND project_id = $2 ORDER BY created_at, id`,
        [req.ctx.tenantId, req.params.id],
      );
      return { items: rows.map(toFile) };
    }),
  );

  // POST /projects/{id}/files: multipart, one file, optional `kind` field (send it before the file).
  app.post<{ Params: { id: string } }>('/projects/:id/files', { preHandler: requireStaff() }, async (req, reply) => {
    const { tenantId } = req.ctx;
    const project = await withTenant(db, tenantId, (tx) => getVisibleProject(tx, req.ctx, req.params.id));
    if (!project) throw notFound('Project not found.');
    if (!req.isMultipart()) throw new AppError(400, 'bad_request', 'Send the file as multipart/form-data.', 'file');

    const limit = await uploadLimitBytes(tenantId);
    const part = await req.file({ limits: { fileSize: limit } });
    if (!part) throw new AppError(422, 'invalid', 'Choose a file to upload.', 'file');
    const kindField = part.fields.kind as { value?: unknown } | undefined;
    const kind = z.enum(KINDS).catch('drawings').parse(kindField?.value);
    const fileName = (part.filename || 'file').replace(/[\\/\0]/g, '_').slice(0, 255);

    const fileId = randomUUID();
    const key = storageKey(tenantId, project.id, fileId);
    const { sizeBytes } = await storeFile(root, key, part.file);
    if (part.file.truncated) {
      await deleteStoredFile(root, key);
      throw new AppError(413, 'too_large', `Files can be up to ${Math.round(limit / 1024 / 1024)} MB.`, 'file');
    }

    try {
      const saved = await withTenant(db, tenantId, async (tx) => {
        const v = await tx.query<{ v: number }>(
          `SELECT coalesce(max(version), 0)::int + 1 AS v FROM project_files WHERE tenant_id = $1 AND project_id = $2 AND file_name = $3`,
          [tenantId, project.id, fileName],
        );
        const { rows } = await tx.query<FileRow>(
          `INSERT INTO project_files (id, tenant_id, project_id, kind, file_name, size_bytes, storage_key, version, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'uploaded')
           RETURNING id, kind, file_name, size_bytes, version, status, created_at`,
          [fileId, tenantId, project.id, kind, fileName, sizeBytes, key, v.rows[0]!.v],
        );
        await writeActivity(tx, req.ctx, project.id, 'file_added', { file_name: fileName, kind, version: v.rows[0]!.v });
        await writeAudit(tx, req.ctx, 'project_file.create', 'project_file', fileId, null, rows[0]);
        return toFile(rows[0]!);
      });
      return reply.status(201).send(saved);
    } catch (e) {
      await deleteStoredFile(root, key);
      throw e;
    }
  });

  // POST /projects/{id}/notify-customer: emails the project contact.
  app.post<{ Params: { id: string } }>('/projects/:id/notify-customer', { preHandler: requireStaff() }, async (req) => {
    const { message } = z
      .object({ message: z.string().trim().max(2000).optional() })
      .strict()
      .parse(req.body ?? {});
    return withTenant(db, req.ctx.tenantId, async (tx) => {
      const p = await getVisibleProject(tx, req.ctx, req.params.id);
      if (!p) throw notFound('Project not found.');
      if (!p.contact_email) throw new AppError(422, 'no_contact', 'Add a contact email to the project first.', 'contact_email');
      const t = await tx.query<{ name: string }>(`SELECT name FROM tenants WHERE id = $1`, [req.ctx.tenantId]);
      await sendEmail({
        to: p.contact_email,
        subject: `${t.rows[0]?.name ?? 'We'} received your project ${p.number}`,
        text: [
          `Hi ${p.contact_name ?? 'there'},`,
          '',
          `We've received "${p.name}" (${p.number}) and started working on it.`,
          p.estimator ? `Your estimator is ${p.estimator.name}.` : '',
          message ?? '',
        ]
          .filter((l) => l !== '')
          .join('\n'),
      });
      await writeActivity(tx, req.ctx, p.id, 'customer_notified', { to: p.contact_email });
      return { sent: true, to: p.contact_email };
    });
  });
};
