import type { OrgRef, ProfileRef, Proposal, ProposalLine } from '../../lib/api';
import { formatDate, formatMoney, TYPE_LABELS } from './format';
import { StatusTag } from './StatusTag';
import { WhyVendor } from './WhyVendor';
import './ui.css';

export const lineTotal = (l: ProposalLine) => (Number(l.quantity) || 0) * (Number(l.unit_price) || 0);
export const linesTotal = (lines: ProposalLine[] = []) => Math.round(lines.reduce((s, l) => s + lineTotal(l), 0) * 100) / 100;

type Props = {
  proposal: Pick<Proposal, 'version_number' | 'amount' | 'currency' | 'data' | 'valid_until' | 'status' | 'sent_at' | 'decision_note'> & { created_at?: string };
  vendor: ProfileRef | null;
  project: { title: string; type?: keyof typeof TYPE_LABELS; address?: string | null } | null;
  viewer: 'client' | 'vendor';
  /** The vendor's company: its name heads the document and its page follows the quotation. */
  org?: OrgRef | null;
  /** Who the quotation is for. */
  customer?: string | null;
};

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** The quotation the customer reads (handoff Quotation / CustAccept): cover with the total, letter, why us, prices, terms;
 *  then the company's page. Vendors see the same as their preview. Prints as a PDF (see `.print-area` in ui.css). */
export function ProposalView({ proposal: p, vendor, project, viewer, org, customer }: Props) {
  const lines = p.data?.lines ?? [];
  const company = org?.name || vendor?.company_name || vendor?.full_name || 'Vendor';
  const highlights = (p.data?.highlights ?? []).filter((h) => h.trim());
  const date = p.sent_at ?? p.created_at ?? null;
  return (
    <div className="quote-pages">
      <article className="doc-sheet quote-doc" aria-label={`Quotation v${p.version_number}`}>
        <header className="quote-head">
          <div className="quote-brand">
            <span className="quote-mark" aria-hidden>
              {initials(company) || 'Q'}
            </span>
            <span>
              <b>{company}</b>
              {org?.city && <span className="small muted"> · {org.city}</span>}
            </span>
          </div>
          <span className="no-print">
            <StatusTag kind="proposal" status={p.status} viewer={viewer} />
          </span>
        </header>

        <section className="quote-cover">
          <div>
            <div className="kicker">Quotation · v{p.version_number}</div>
            <h2>{project?.title ?? 'Project'}</h2>
            <dl className="meta">
              {customer && (
                <div>
                  <dt>Prepared for</dt>
                  <dd>{customer}</dd>
                </div>
              )}
              {project?.type && (
                <div>
                  <dt>Work</dt>
                  <dd>{TYPE_LABELS[project.type]}</dd>
                </div>
              )}
              {project?.address && (
                <div>
                  <dt>Job site</dt>
                  <dd>{project.address}</dd>
                </div>
              )}
              <div>
                <dt>Date</dt>
                <dd>{date ? formatDate(date) : 'Draft'}</dd>
              </div>
              <div>
                <dt>Valid until</dt>
                <dd>{formatDate(p.valid_until)}</dd>
              </div>
            </dl>
          </div>
          <div className="quote-total" aria-label="Quotation total">
            <span className="small">Total</span>
            <b>{formatMoney(p.amount, p.currency)}</b>
            <span className="small">{lines.length ? `${lines.length} item${lines.length === 1 ? '' : 's'} · ` : ''}see the prices below</span>
          </div>
        </section>

        {p.data?.cover_letter && (
          <section className="quote-letter">
            <p className="notes">{p.data.cover_letter}</p>
          </section>
        )}

        {highlights.length > 0 && (
          <section>
            <h3 className="small kicker">Why {company.replace(/\.$/, '')} for this project</h3>
            <ul className="quote-why">
              {highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </section>
        )}

        {p.data?.scope && (
          <section>
            <h3 className="small kicker">Scope</h3>
            <p className="notes">{p.data.scope}</p>
          </section>
        )}
        {lines.length > 0 && (
          <section>
            <h3 className="small kicker">Prices</h3>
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
          </section>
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
        <footer className="quote-foot small muted">
          {company} · Quotation v{p.version_number}
          {p.valid_until ? ` · valid until ${formatDate(p.valid_until)}` : ''}. Accept it on PLAN N BID with your PO or subcontract number.
        </footer>
        {p.decision_note && (
          <div className="banner banner--info no-print">
            <span>
              <b>{p.status === 'revision_requested' ? 'Revision requested' : 'Client’s note'}:</b> {p.decision_note}
            </span>
          </div>
        )}
      </article>

      {org && (
        <section className="qdoc quote-page2" aria-label={`Why ${org.name}`}>
          <div className="pgbrk">
            <span>Page 2 · Why {org.name.replace(/\.$/, '')}</span>
            <span>v{p.version_number}</span>
          </div>
          <WhyVendor org={org} />
          <p className="small muted" style={{ marginBottom: 0 }}>
            This page describes {org.name.replace(/\.$/, '')}. It does not change the scope, price or terms of the quotation.
          </p>
        </section>
      )}
    </div>
  );
}

/** Saves the quotation as a PDF through the browser's print dialog (only the document prints). */
export function printQuotation() {
  document.body.classList.add('printing-quote');
  const done = () => {
    document.body.classList.remove('printing-quote');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
