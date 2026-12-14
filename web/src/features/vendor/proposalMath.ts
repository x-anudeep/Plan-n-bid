import type { Proposal, ProposalData, ProposalLine, RateCard } from '../../lib/api';
import { linesTotal } from '../../app/ui';

export { linesTotal };

export const blankLine = (): ProposalLine => ({ description: '', quantity: 1, unit: 'ea', unit_price: 0 });

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Prices lines from a rate card where the description matches a card item (case and spacing ignored). */
export function applyRateCard(lines: ProposalLine[], card: RateCard): { lines: ProposalLine[]; matched: number } {
  const byItem = new Map(card.items.map((i) => [norm(i.item), i]));
  let matched = 0;
  const out = lines.map((l) => {
    const hit = byItem.get(norm(l.description));
    if (!hit) return l;
    matched++;
    return { ...l, unit: hit.unit || l.unit, unit_price: Number(hit.price) || 0 };
  });
  return { lines: out, matched };
}

/** Lines without a description are dropped; numbers are made numbers. */
export function cleanLines(lines: ProposalLine[]): ProposalLine[] {
  return lines
    .filter((l) => l.description.trim())
    .map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity) || 0, unit: l.unit.trim() || 'ea', unit_price: Number(l.unit_price) || 0 }));
}

/** Fields for the next version: the latest one, unchanged, as a new draft. */
export function nextVersionInput(latest: Pick<Proposal, 'project_id' | 'amount' | 'currency' | 'data' | 'valid_until'>) {
  const data: ProposalData = { ...latest.data, lines: latest.data?.lines?.map((l) => ({ ...l })) };
  return { project_id: latest.project_id, amount: latest.amount, currency: latest.currency, data, valid_until: latest.valid_until };
}

/** Default validity: 30 days from today (yyyy-mm-dd). */
export function defaultValidUntil(now = new Date()) {
  const d = new Date(now.getTime() + 30 * 86_400_000);
  return d.toISOString().slice(0, 10);
}
