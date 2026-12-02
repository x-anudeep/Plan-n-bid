import type { Queryable } from '../../db/index.js';
import { answerSchemas, isQuestionKey, type Answers } from './questions.v1.js';

export async function loadStatus(tx: Queryable, tenantId: string): Promise<string> {
  const { rows } = await tx.query<{ onboarding_status: string }>(`SELECT onboarding_status FROM tenants WHERE id = $1`, [tenantId]);
  return rows[0]?.onboarding_status ?? 'not_started';
}

/** Saved answers, re-validated (answers that no longer fit the schema are ignored). */
export async function loadAnswers(tx: Queryable, tenantId: string): Promise<Answers> {
  const { rows } = await tx.query<{ question_key: string; answer: unknown }>(
    `SELECT question_key, answer FROM onboarding_answers WHERE tenant_id = $1`,
    [tenantId],
  );
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    if (!isQuestionKey(r.question_key)) continue;
    const parsed = answerSchemas[r.question_key].safeParse(r.answer);
    if (parsed.success) out[r.question_key] = parsed.data;
  }
  return out as Answers;
}
