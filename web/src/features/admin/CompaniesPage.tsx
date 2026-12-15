import { useState } from 'react';
import {
  adminCreateOrg,
  inviteTeamMembers,
  listOrgInvites,
  listOrgMembers,
  listOrgsAdmin,
  resendOrgInvite,
  revokeOrgInvite,
  ORG_ROLE_LABELS,
  ORG_ROLES,
  type AdminOrg,
  type OrgRole,
} from '../../lib/api';
import { ErrorBanner, Loading, PageHeader, Pill, Sheet, errorMessage, formatDate, useLoad } from '../../app/ui';

/** Admin: one company's people and open invites; invite more. */
function CompanyDetail({ org, onChanged }: { org: AdminOrg; onChanged: () => Promise<unknown> }) {
  const { data, error, reload } = useLoad(async () => {
    const [members, invites] = await Promise.all([listOrgMembers(org.id), listOrgInvites(org.id)]);
    return { members, invites };
  }, [org.id]);
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState<OrgRole>('pm');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg({});
    try {
      await fn();
      setMsg({ ok });
      await Promise.all([reload(), onChanged()]);
      return true;
    } catch (e) {
      setMsg({ error: errorMessage(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Loading the company…" />;
  const list = emails.split(/[\s,;]+/).filter(Boolean);
  return (
    <div className="stack" style={{ gap: 14, padding: '8px 0 16px' }}>
      {msg.ok && (
        <div className="banner banner--ok" role="status">
          {msg.ok}
        </div>
      )}
      {msg.error && <ErrorBanner error={msg.error} />}
      <div className="split">
        <div className="main" style={{ gap: 12 }}>
          <Sheet right={data.members.length}>People</Sheet>
          {data.members.length ? (
            <ul className="rows" aria-label={`People at ${org.name}`}>
              {data.members.map((m) => (
                <li key={m.id}>
                  <span className="grow">
                    <span className="title">{m.full_name || m.email}</span>
                    <span className="meta small muted">{m.email}</span>
                  </span>
                  <span className="small">{m.org_role ? ORG_ROLE_LABELS[m.org_role] : '—'}</span>
                  <Pill tone={m.status === 'approved' ? 'ok' : 'n'}>{m.status === 'approved' ? 'Active' : m.status}</Pill>
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">Nobody has joined yet.</p>
          )}
          <Sheet right={data.invites.length}>Open invites</Sheet>
          {data.invites.length ? (
            <ul className="rows" aria-label={`Invites to ${org.name}`}>
              {data.invites.map((i) => (
                <li key={i.id}>
                  <span className="grow">
                    <span className="title">{i.email}</span>
                    <span className="meta small muted">
                      {ORG_ROLE_LABELS[i.org_role]} · expires {formatDate(i.expires_at)}
                    </span>
                  </span>
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => void run(() => resendOrgInvite(i.id), `Invite re-sent to ${i.email}.`)}>
                    Resend
                  </button>
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => void run(() => revokeOrgInvite(i.id), `Invite to ${i.email} withdrawn.`)}>
                    Withdraw
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">No open invites.</p>
          )}
        </div>
        <aside>
          <section className="stack" style={{ gap: 10 }}>
            <Sheet>Invite people</Sheet>
            <label className="field">
              <span>Emails</span>
              <textarea className="input" value={emails} placeholder="one@company.com, two@company.com" onChange={(e) => setEmails(e.target.value)} />
            </label>
            <label className="field">
              <span>Role</span>
              <select className="select" value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
                {ORG_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ORG_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn primary"
              disabled={busy || !list.length}
              onClick={() =>
                void run(() => inviteTeamMembers(list, role, org.id), `Invited ${list.length} ${list.length === 1 ? 'person' : 'people'} to ${org.name}.`).then(
                  (ok) => ok && setEmails(''),
                )
              }
            >
              Send invites
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** Admin: vendor companies (workspaces). Create one and invite its first admin; manage people and invites. */
export default function CompaniesPage() {
  const { data, error, reload } = useLoad(() => listOrgsAdmin(), []);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState('');

  async function create() {
    setBusy(true);
    setMsg({});
    try {
      const o = await adminCreateOrg({ name, city, ownerEmail: owner });
      setMsg({ ok: `${o.name} created. ${owner.trim()} got an invite; they join as its admin when they sign up, then wait for your approval on Users.` });
      setName('');
      setCity('');
      setOwner('');
      setCreating(false);
      setOpenId(o.id);
      await reload();
    } catch (e) {
      setMsg({ error: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Loading error={error} onRetry={() => void reload()} what="Loading companies…" />;
  const shown = data.filter((o) => `${o.name} ${o.city ?? ''} ${o.admins.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="stack">
      <PageHeader
        title="Companies."
        kicker="Admin"
        sub="Vendor workspaces. Each company shares its projects, quotations, rate cards and bid requests with its own team."
        actions={
          !creating && (
            <button type="button" className="btn primary" onClick={() => setCreating(true)}>
              New company
            </button>
          )
        }
      />
      {msg.ok && (
        <div className="banner banner--ok" role="status">
          {msg.ok}
        </div>
      )}
      {msg.error && <ErrorBanner error={msg.error} />}
      {creating && (
        <section className="card stack" aria-label="New company" style={{ gap: 12 }}>
          <h2 className="disp" style={{ fontSize: 22, margin: 0 }}>
            New company
          </h2>
          <div className="fields">
            <label className="field">
              <span>Company name</span>
              <input className="input" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mesa Windows & Doors" />
            </label>
            <label className="field">
              <span>City (optional)</span>
              <input className="input" value={city} maxLength={120} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Phoenix, Arizona" />
            </label>
          </div>
          <label className="field">
            <span>First admin’s email</span>
            <input className="input" type="email" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="owner@company.com" />
          </label>
          <p className="small muted" style={{ margin: 0 }}>
            They get an invite email. Signing up with that address puts them in this company as its admin; you approve them on Users like any sign-up. They then invite their own
            team.
          </p>
          <div className="row-actions">
            <button type="button" className="btn primary" disabled={busy || !name.trim() || !owner.trim()} onClick={() => void create()}>
              {busy ? 'Creating…' : 'Create and invite'}
            </button>
            <button type="button" className="btn ghost" onClick={() => setCreating(false)}>
              Cancel
            </button>
          </div>
        </section>
      )}
      <input className="input" style={{ maxWidth: 320 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" aria-label="Search companies" />
      <div className="table-wrap">
        <table className="data" aria-label="Companies">
          <thead>
            <tr>
              <th scope="col">Company</th>
              <th scope="col">Admins</th>
              <th scope="col" className="right">
                People
              </th>
              <th scope="col" className="right">
                Open invites
              </th>
              <th scope="col">Created</th>
              <th scope="col">
                <span className="vh">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => [
              <tr key={o.id}>
                <td>
                  <b>{o.name}</b>
                  {o.city && (
                    <span className="small muted" style={{ display: 'block' }}>
                      {o.city}
                    </span>
                  )}
                </td>
                <td className="small">{o.admins.length ? o.admins.join(', ') : <span className="muted">Waiting for the first admin</span>}</td>
                <td className="right num">
                  {o.active_members}
                  {o.members !== o.active_members ? ` / ${o.members}` : ''}
                </td>
                <td className="right num">{o.open_invites || '—'}</td>
                <td className="small muted">{formatDate(o.created_at)}</td>
                <td className="right">
                  <button type="button" className="btn" aria-expanded={openId === o.id} onClick={() => setOpenId(openId === o.id ? null : o.id)}>
                    {openId === o.id ? 'Close' : 'Manage'}
                  </button>
                </td>
              </tr>,
              openId === o.id && (
                <tr key={`${o.id}-detail`}>
                  <td colSpan={6}>
                    <CompanyDetail org={o} onChanged={reload} />
                  </td>
                </tr>
              ),
            ])}
            {!shown.length && (
              <tr>
                <td colSpan={6} className="empty">
                  {data.length ? 'No company matches.' : 'No companies yet. Approving a vendor also creates their company.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
