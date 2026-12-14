import type { Bid, BidItem, BidWithSupplier, ProposalLine } from '../../lib/api';

/** Each supplier's newest bid version (the one that counts), cheapest first. */
export function latestBids<T extends Bid>(bids: T[]): T[] {
  const by = new Map<string, T>();
  for (const b of bids) {
    const cur = by.get(b.supplier_id);
    if (!cur || b.version_number > cur.version_number) by.set(b.supplier_id, b);
  }
  return [...by.values()].sort((a, b) => a.amount - b.amount);
}

/** Unit price the bid gives for item `i` (prices are stored in item order, with the item name as a check). */
export function unitPrice(bid: Pick<Bid, 'data'>, i: number, item: BidItem): number | null {
  const prices = bid.data?.prices ?? [];
  const byIndex = prices[i];
  if (byIndex && byIndex.item === item.item) return Number(byIndex.unit_price);
  const byName = prices.find((p) => p.item === item.item);
  return byName ? Number(byName.unit_price) : null;
}

export function bidTotal(items: BidItem[], unitPrices: (number | null)[]): number {
  return Math.round(items.reduce((s, it, i) => s + (Number(it.quantity) || 0) * (unitPrices[i] ?? 0), 0) * 100) / 100;
}

/** Proposal lines → bid-request items (what the vendor needs to buy). */
export const itemsFromLines = (lines: ProposalLine[] = []): BidItem[] =>
  lines.filter((l) => l.description.trim()).map((l) => ({ item: l.description.trim(), quantity: Number(l.quantity) || 0, unit: l.unit || 'ea' }));

export const supplierName = (b: Pick<BidWithSupplier, 'supplier'> | { supplier: { company_name: string | null; full_name: string | null } | null }) =>
  b.supplier?.company_name || b.supplier?.full_name || 'Supplier';
