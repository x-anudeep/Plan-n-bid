import type { Project, Proposal, ProjectVendor } from '../../lib/api';
import type { Tone } from '../../app/ui';

type Input = Pick<Project, 'status' | 'due_date'> & {
  proposals: Pick<Proposal, 'status' | 'version_number' | 'sent_at' | 'decided_at' | 'amount' | 'currency'>[];
  project_vendors?: Pick<ProjectVendor, 'status' | 'expected_by'>[];
};

export type Stage = {
  key: 'draft' | 'waiting' | 'declined' | 'pricing' | 'ready' | 'accepted' | 'closed';
  label: string;
  tone: Tone;
  cta: string;
  primary: boolean;
};

/** Where a request stands for the customer (handoff MyQuotations / RequestWaiting / QuotationProgress). */
export function customerStage(p: Input): Stage {
  const responses = p.project_vendors ?? [];
  if (p.status === 'draft') return { key: 'draft', label: 'Not sent', tone: 'n', cta: 'Continue', primary: true };
  if (p.status === 'closed') return { key: 'closed', label: 'Withdrawn', tone: 'n', cta: 'Details', primary: false };
  if (p.status === 'accepted') return { key: 'accepted', label: 'Accepted', tone: 'ok', cta: 'Details', primary: false };
  if (p.proposals.some((x) => x.status === 'sent')) return { key: 'ready', label: 'Quotation ready', tone: 'sel', cta: 'Review and decide', primary: true };
  if (responses.some((r) => r.status === 'accepted') || p.proposals.some((x) => x.status === 'revision_requested'))
    return { key: 'pricing', label: 'Being priced', tone: 'attn', cta: 'See progress', primary: false };
  if (responses.length && responses.every((r) => r.status === 'declined'))
    return { key: 'declined', label: 'Declined so far', tone: 'bad', cta: 'Details', primary: false };
  return { key: 'waiting', label: 'Waiting for review', tone: 'n', cta: 'See request', primary: false };
}

/** Earliest date an accepting vendor expects to send the quotation. */
export function expectedBy(p: Input): string | null {
  return (p.project_vendors ?? []).filter((r) => r.status === 'accepted' && r.expected_by).map((r) => r.expected_by!).sort()[0] ?? null;
}
