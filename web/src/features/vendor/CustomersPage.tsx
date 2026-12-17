import { useState, type FormEvent } from 'react';
import { inviteCustomer, listCustomerInvites, listCustomers, resendCustomerInvite, revokeCustomerInvite } from '../../lib/api';
import { ConfirmBar, ErrorBanner, Loading, PageHeader, Pill, Sheet, Stats, errorMessage, formatDate, useLoad } from '../../app/ui';
import './vendor.css';

/** Vendor: invite customers by email (their requests come to this company only) and see who joined. */
export default function CustomersPage() {
  const { data, error: loadError, reload } = useLoad(async () => {
    const [customers, invites] = await Promise.all([listCustomers(), listCustomerInvites()]);
    return { customers, invites };
  }, []);
  const [form, setForm] = useState({ email: '', name: '', message: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [withdraw, setWithdraw] = useState<{ id: string; email: string } | null>(null);

  if (!data) return <Loading error={loadError} onRetry={() => void reload()} what="Loading your customers…" />;
  const { customers, invites } = data;

  async function run(label: string, fn: () => Promise<unknown>, done: string) {
    setBusy(label);
    setError(null);
    setOk(null);
    try {
      await fn();
      await reload();
      setOk(done);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    const email = form.email.trim();
    if (!email) return setError('Enter the customer’s email.');
    if (await run('invite', () => inviteCustomer(email, form.name, form.message), `Invite sent to ${email}. The link works for 30 days.`)) {
      setForm({ email: '', name: '', message: '' });
    }
  }

  return (
    <div className="stack">
      <PageHeader title="Customers" sub="Invite a customer by email. They create an account from the link and send their plans to you, and only you." />
      {error && <ErrorBanner error={error} />}
      {ok && (
        <div className="banner banner--ok" role="status">
          {ok}
        </div>
      )}
      {withdraw && (
        <ConfirmBar
          text={`Withdraw the invite to ${withdraw.email}? The link stops working.`}
          label="Withdraw"
          busy={!!busy}
          onCancel={() => setWithdraw(null)}
          onConfirm={() => {
            const w = withdraw;
            setWithdraw(null);
            void run(`rev-${w.id}`, () => revokeCustomerInvite(w.id), 'Invite withdrawn.');
          }}
        />
      )}
      <Stats
        items={[
          [String(customers.length), 'customers'],
          [String(customers.reduce((s, c) => s + c.open_requests, 0)), 'open requests'],
          [String(invites.length), 'invites waiting'],
        ]}
      />

      <section className="form-section">
        <h2>Invite a customer</h2>
        <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void send(e)}>
          <div className="fields">
            <label className="field">
              <span>Email</span>
              <input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="buyer@customer.com" />
            </label>
            <label className="field">
              <span>Name (optional)</span>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Dana Diaz" />
            </label>
          </div>
          <label className="field">
            <span>Note in the email (optional)</span>
            <textarea className="input" maxLength={1000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Send us the plan set for Canyon Ridge and we’ll price it this week." />
          </label>
          <div className="row-actions">
            <button type="submit" className="btn primary" disabled={!!busy}>
              {busy === 'invite' ? 'Sending…' : 'Send invite'}
            </button>
            <span className="small muted">New customers still wait for a PLAN N BID admin to approve their account.</span>
          </div>
        </form>
      </section>

      <section>
        <Sheet right={String(invites.length)}>Invites waiting</Sheet>
        {invites.length ? (
          <ul className="rows" aria-label="Invites waiting">
            {invites.map((i) => (
              <li key={i.id}>
                <span className="grow">
                  <span className="title">{i.name ? `${i.name} · ${i.email}` : i.email}</span>
                  <span className="meta small muted">
                    sent {formatDate(i.created_at)} · {new Date(i.expires_at) < new Date() ? 'expired' : `expires ${formatDate(i.expires_at)}`}
                  </span>
                </span>
                <span className="row-actions">
                  <button type="button" className="btn" disabled={!!busy} onClick={() => void run(`re-${i.id}`, () => resendCustomerInvite(i.id), `Sent the invite to ${i.email} again.`)}>
                    {busy === `re-${i.id}` ? 'Sending…' : 'Resend'}
                  </button>
                  <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setWithdraw({ id: i.id, email: i.email })}>
                    Withdraw
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No invites waiting.</p>
        )}
      </section>

      <section>
        <Sheet right={String(customers.length)}>Your customers</Sheet>
        {customers.length ? (
          <ul className="rows" aria-label="Customers">
            {customers.map((c) => (
              <li key={c.id}>
                <span className="grow">
                  <span className="title">{c.full_name || c.email}</span>
                  <span className="meta small muted">
                    {[c.company_name, c.email, `joined ${formatDate(c.joined_at)}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="small">
                  {c.requests} request{c.requests === 1 ? '' : 's'}
                  {c.open_requests ? ` · ${c.open_requests} open` : ''}
                </span>
                {c.status === 'approved' ? <Pill tone="ok">Active</Pill> : c.status === 'pending' ? <Pill tone="attn">Awaiting approval</Pill> : <Pill tone="bad">Suspended</Pill>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No customers yet. Invite one above.</p>
        )}
      </section>
    </div>
  );
}
