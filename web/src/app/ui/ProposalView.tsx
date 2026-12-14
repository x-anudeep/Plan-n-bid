import type { ProfileRef, Proposal, ProposalLine } from '../../lib/api';
import { formatDate, formatMoney, TYPE_LABELS } from './format';
import { StatusTag } from './StatusTag';
import './ui.css';

export const lineTotal = (l: ProposalLine) => (Number(l.quantity) || 0) * (Number(l.unit_price) || 0);
export const linesTotal = (lines: ProposalLine[] = []) => Math.round(lines.reduce((s, l) => s + lineTotal(l), 0) * 100) / 100;

type Props = {
  proposal: Pick<Proposal, 'version_number' | 'amount' | 'currency' | 'data' | 'valid_until' | 'status' | 'sent_at' | 'decision_note'>;
  vendor: ProfileRef | null;
  project: { title: string; type?: keyof typeof TYPE_LABELS } | null;
  viewer: 'client' | 'vendor';
};

/** Read-only proposal as the client sees it (handoff CustAccept / V3Proposal). Vendors use it as the preview. */
export function ProposalView({ proposal: p, vendor, project, viewer }: Props) {
  const lines = p.data?.lines ?? [];
  const vendorName = vendor?.company_name || vendor?.full_name || 'Vendor';
  return (
    <article className="doc-sheet" aria-label={`Proposal v${p.version_number}`}>
      <div className="row-actions" style={{ justifyContent: 'space-between' }}>
        <div>
          <div className="kicker">
            Proposal v{p.version_number} · from {vendorName}
          </div>
          <h2>{project?.title ?? 'Project'}</h2>
        </div>
        <StatusTag kind="proposal" status={p.status} viewer={viewer} />
      </div>
      <dl className="meta">
        <div>
          <dt>Vendor</dt>
          <dd>{vendorName}</dd>
        </div>
        {project?.type && (
          <div>
            <dt>Type</dt>
            <dd>{TYPE_LABELS[project.type]}</dd>
          </div>
        )}
        <div>
          <dt>Sent</dt>
          <dd>{formatDate(p.sent_at)}</dd>
        </div>
        <div>
          <dt>Valid until</dt>
          <dd>{formatDate(p.valid_until)}</dd>
        </div>
      </dl>
      {p.data?.scope && (
        <section>
          <h3 className="small kicker">Scope</h3>
          <p className="notes">{p.data.scope}</p>
        </section>
      )}
      {lines.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" className="right">
                  Qty
                </th>
                <th scope="col">Unit</th>
                <th scope="col" className="right">
                  Unit price
                </th>
                <th scope="col" className="right">
                  Price
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.description}</td>
                  <td className="right num">{l.quantity}</td>
                  <td>{l.unit}</td>
                  <td className="right num">{formatMoney(Number(l.unit_price) || 0, p.currency)}</td>
                  <td className="right num">{formatMoney(lineTotal(l), p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="total">
        <span>Total</span>
        <span>{formatMoney(p.amount, p.currency)}</span>
      </div>
      {p.data?.notes && (
        <section>
          <h3 className="small kicker">Assumptions and notes</h3>
          <p className="notes">{p.data.notes}</p>
        </section>
      )}
      {p.data?.terms && (
        <section>
          <h3 className="small kicker">Not included · terms</h3>
          <p className="notes">{p.data.terms}</p>
        </section>
      )}
      {p.decision_note && (
        <div className="banner banner--info">
          <span>
            <b>{p.status === 'revision_requested' ? 'Revision requested' : 'Client’s note'}:</b> {p.decision_note}
          </span>
        </div>
      )}
    </article>
  );
}
