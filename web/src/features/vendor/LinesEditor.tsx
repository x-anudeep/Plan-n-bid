import type { ProposalLine } from '../../lib/api';
import { formatMoney, lineTotal } from '../../app/ui';
import { blankLine } from './proposalMath';

type Props = { lines: ProposalLine[]; currency: string; onChange: (lines: ProposalLine[]) => void; disabled?: boolean };

/** Editable line items (handoff V3Estimate sheet: blue cells are yours to change). */
export function LinesEditor({ lines, currency, onChange, disabled }: Props) {
  const set = (i: number, patch: Partial<ProposalLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const num = (v: string) => (v === '' ? 0 : Number(v));
  return (
    <div>
      <div className="table-wrap">
        <table className="data lines" aria-label="Line items">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col" className="right" style={{ width: 90 }}>
                Qty
              </th>
              <th scope="col" style={{ width: 80 }}>
                Unit
              </th>
              <th scope="col" className="right" style={{ width: 130 }}>
                Unit price
              </th>
              <th scope="col" className="right" style={{ width: 120 }}>
                Price
              </th>
              <th scope="col" style={{ width: 40 }}>
                <span className="vh">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>
                  <input className="input cell" value={l.description} disabled={disabled} aria-label={`Item ${i + 1}`} onChange={(e) => set(i, { description: e.target.value })} placeholder="e.g. Double-hung window 36×48" />
                </td>
                <td>
                  <input className="input cell right" type="number" min={0} step="any" value={l.quantity} disabled={disabled} aria-label={`Quantity ${i + 1}`} onChange={(e) => set(i, { quantity: num(e.target.value) })} />
                </td>
                <td>
                  <input className="input cell" value={l.unit} disabled={disabled} aria-label={`Unit ${i + 1}`} onChange={(e) => set(i, { unit: e.target.value })} />
                </td>
                <td>
                  <input className="input cell right" type="number" min={0} step="0.01" value={l.unit_price} disabled={disabled} aria-label={`Unit price ${i + 1}`} onChange={(e) => set(i, { unit_price: num(e.target.value) })} />
                </td>
                <td className="right num">{formatMoney(lineTotal(l), currency)}</td>
                <td>
                  <button type="button" className="btn ghost" disabled={disabled} aria-label={`Remove item ${i + 1}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
            {!lines.length && (
              <tr>
                <td colSpan={6} className="empty">
                  No line items yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" style={{ marginTop: 10 }} disabled={disabled} onClick={() => onChange([...lines, blankLine()])}>
        Add line
      </button>
    </div>
  );
}
