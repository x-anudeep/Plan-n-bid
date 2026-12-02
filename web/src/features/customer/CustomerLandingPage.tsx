import { useSession } from '../../app/session/useSession';
import '../auth/auth.css';

/**
 * Customer portal landing (placeholder for the quotations list, handoff CustQuotes).
 * Requests and quotations come in a later sprint; for now: who you are and an empty list.
 */
export default function CustomerLandingPage() {
  const { user, company, tenant } = useSession();
  const fab = tenant?.name ?? 'your fabricator';
  const first = (user?.name ?? '').split(/\s+/)[0];

  return (
    <div className="au" style={{ gap: 28 }}>
      <div className="cust-head">
        <div>
          <div className="kicker">{company?.name ?? 'Your company'}</div>
          <h1 className="disp" style={{ fontSize: 40, marginTop: 6 }}>
            Your quotations from {fab}.
          </h1>
          <p className="muted" style={{ marginTop: 8 }}>
            {first ? `Welcome, ${first}. ` : ''}Every request you send shows up here. Open a quotation to accept it, ask for a revision, or decline.
          </p>
        </div>
      </div>

      <section aria-labelledby="mq-title">
        <h2 id="mq-title" className="au-sheet" style={{ margin: 0 }}>
          <span>My quotations</span>
          <span>0</span>
        </h2>
        <table className="cust-tt" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Sent</th>
              <th scope="col">Status</th>
              <th scope="col">Quotation</th>
            </tr>
          </thead>
        </table>
        <div className="cust-empty" style={{ marginTop: 16 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>No quotations yet.</p>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            When {fab} sends you a quotation, it shows up here with its status and price.
          </p>
        </div>
      </section>

      <p className="muted small">Prices are what {fab} quoted you. Questions? Reply to your estimator from the quotation.</p>
    </div>
  );
}
