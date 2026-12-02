import type { FastifyPluginAsync } from 'fastify';
import { withTenant } from '../../db/index.js';
import { requirePermission, requireStaff } from '../../middleware/auth.js';
import { AppError, notFound } from '../../middleware/errors.js';
import { GROUPS, QUESTIONS, QUESTIONS_VERSION, answerSchemas, isQuestionKey } from './questions.v1.js';
import { loadAnswers, loadStatus } from './onboarding.store.js';
import { buildPreview } from './onboarding.service.js';
import { applyOnboarding } from './apply.service.js';

const guard = { preHandler: [requireStaff(), requirePermission('team.manage')] };

export const onboardingRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;

  // GET /onboarding: questions with current answers, status, and where to resume.
  app.get('/onboarding', guard, async (req) =>
    withTenant(db, req.ctx.tenantId, async (tx) => {
      const [status, answers] = await Promise.all([loadStatus(tx, req.ctx.tenantId), loadAnswers(tx, req.ctx.tenantId)]);
      const next = QUESTIONS.find((q) => !(q.key in answers));
      return {
        status,
        version: QUESTIONS_VERSION,
        groups: GROUPS.map((g) => ({ ...g, question_keys: QUESTIONS.filter((q) => q.group === g.key).map((q) => q.key) })),
        questions: QUESTIONS.map((q) => ({ ...q, answer: answers[q.key] ?? null })),
        next_key: next?.key ?? null,
        complete: QUESTIONS.every((q) => q.optional || q.key in answers),
      };
    }),
  );

  // GET /onboarding/preview: generated config + diff against the current setup.
  app.get('/onboarding/preview', guard, async (req) =>
    withTenant(db, req.ctx.tenantId, async (tx) => {
      const { config, diff, missing } = await buildPreview(tx, req.ctx.tenantId);
      return { config, diff, missing, ready: missing.length === 0 };
    }),
  );

  // POST /onboarding/apply: write the generated config, then send invites.
  app.post('/onboarding/apply', guard, async (req) => applyOnboarding(db, req.ctx, app.deps.createInvite));

  // PUT /onboarding/answers/{key}: { answer }. Validated per question, saved, status → in_progress.
  app.put<{ Params: { key: string } }>('/onboarding/answers/:key', guard, async (req) => {
    const { key } = req.params;
    if (!isQuestionKey(key)) throw notFound('Unknown question.');
    const body = (req.body ?? {}) as { answer?: unknown };
    if (body.answer === undefined) throw new AppError(422, 'invalid', 'Send an answer.', 'answer');
    const parsed = answerSchemas[key].safeParse(body.answer);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      throw new AppError(422, 'invalid', issue.message, ['answer', ...issue.path].join('.'));
    }
    return withTenant(db, req.ctx.tenantId, async (tx) => {
      await tx.query(
        `INSERT INTO onboarding_answers (tenant_id, question_key, answer, version, answered_by)
         VALUES ($1, $2, $3::jsonb, $4, $5)
         ON CONFLICT (tenant_id, question_key)
         DO UPDATE SET answer = EXCLUDED.answer, version = EXCLUDED.version, answered_by = EXCLUDED.answered_by, updated_at = now()`,
        [req.ctx.tenantId, key, JSON.stringify(parsed.data), QUESTIONS_VERSION, req.ctx.userId],
      );
      await tx.query(
        `UPDATE tenants SET onboarding_status = 'in_progress', updated_at = now() WHERE id = $1 AND onboarding_status = 'not_started'`,
        [req.ctx.tenantId],
      );
      return { key, answer: parsed.data, status: await loadStatus(tx, req.ctx.tenantId) };
    });
  });
};
