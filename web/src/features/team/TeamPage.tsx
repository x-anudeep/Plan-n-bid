import { useMemo, useState } from 'react';
import {
  deactivateMember, getMyOrg, inviteTeamMembers, listOrgInvites, listTeam, reactivateMember, resendOrgInvite, revokeOrgInvite,
  setMemberRole, setRolePermissions, ORG_ROLE_DEFAULTS, ORG_ROLE_LABELS, ORG_ROLES, TEAM_CAPABILITIES, rolePerms,
  type OrgInvite, type OrgRole, type TeamMember,
} from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { ConfirmBar, ErrorBanner, Loading, PageHeader, Pill, Sheet, errorMessage, formatDate, useLoad, useToast } from '../../app/ui';
import { TeamTabs } from './TeamTabs';
import './team.css';

type Filter = 'all' | 'active' | 'invited' | 'off';
const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['active', 'Active'],
  ['invited', 'Invited'],
  ['off', 'Deactivated'],
];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const splitEmails = (t: string) => [...new Set(t.split(/[,\s;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 864e5));
const TEAM_ROLES = ORG_ROLES.filter((r): r is Exclude<OrgRole, 'admin'> => r !== 'admin');
type Matrix = Record<Exclude<OrgRole, 'admin'>, string[]>;
const SHORT: Record<OrgRole, string> = { admin: 'Admin', pm: 'PM', purchasing: 'Purch.', drafter: 'Detail.' };

function lastSeen(m: TeamMember) {
  if (m.status === 'suspended') return 'Deactivated';
  if (!m.last_sign_in_at) return 'Not signed in yet';
  const d = new Date(m.last_sign_in_at);
  const today = new Date().toDateString() === d.toDateString();
  return today ? `Today, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : formatDate(m.last_sign_in_at);
}

/** Team (prototype Team.jsx): invite people, roles, deactivate, and what each role can do. */
export default function TeamPage() {
  const { session, can, refresh } = useSession();
  const isAdmin = can('team.manage');
  const team = useLoad(() => Promise.all([listTeam(), isAdmin ? listOrgInvites() : Promise.resolve([] as OrgInvite[]), getMyOrg()]), [isAdmin]);
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState<OrgRole>('pm');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<TeamMember | null>(null);
  const [draft, setDraft] = useState<Matrix | null>(null);

  const [members, invites, org] = team.data ?? [[], [], null];
  const saved: Matrix = useMemo(() => ({ pm: rolePerms(org, 'pm'), purchasing: rolePerms(org, 'purchasing'), drafter: rolePerms(org, 'drafter') }), [org]);

  if (!team.data) return <Loading error={team.error} onRetry={() => void team.reload()} what="Loading your team…" />;

  const run = async (key: string, fn: () => Promise<unknown>, text: string) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await team.reload();
      await refresh(); // my own role or permissions may have changed
      toast.show({ text });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const active = members.filter((m) => m.status === 'approved');
  const off = members.filter((m) => m.status === 'suspended');
  const counts: Record<Filter, number> = { all: members.length + invites.length, active: active.length, invited: invites.length, off: off.length };
  const shownMembers = filter === 'invited' ? [] : members.filter((m) => filter === 'all' || (filter === 'active' ? m.status === 'approved' : m.status === 'suspended'));
  const shownInvites = filter === 'all' || filter === 'invited' ? invites : [];
  const admins = active.filter((m) => m.org_role === 'admin').length;

  const list = splitEmails(emails);
  const badEmail = list.find((e) => !EMAIL.test(e));
  const canSend = list.length > 0 && !badEmail;
  const sendInvites = () =>
    void run('invite', () => inviteTeamMembers(list, role), `Invited ${list.length} ${list.length === 1 ? 'person' : 'people'} as ${ORG_ROLE_LABELS[role]}. The link works for 7 days.`).then(() => {
      setEmails('');
      setInviteOpen(false);
    });

  const cur = draft ?? saved;
  const changed = draft ? TEAM_ROLES.reduce((n, r) => n + TEAM_CAPABILITIES.filter((c) => c.perms.every((p) => draft[r].includes(p)) !== c.perms.every((p) => saved[r].includes(p))).length, 0) : 0;
  const custom = TEAM_ROLES.some((r) => saved[r].join() !== ORG_ROLE_DEFAULTS[r].join());
  const toggle = (r: Exclude<OrgRole, 'admin'>, perms: string[]) => {
    if (!draft) return;
    const on = perms.every((p) => draft[r].includes(p));
    const next = on ? draft[r].filter((p) => !perms.includes(p)) : [...new Set([...draft[r], ...perms])];
    setDraft({ ...draft, [r]: next.sort() });
  };

  const headline =
    `${active.length} ${active.length === 1 ? 'person' : 'people'} on ${session?.profile.org?.name ?? 'your team'}.` +
    (invites.length ? ` ${invites.length} invite${invites.length === 1 ? '' : 's'} waiting.` : '');

  return (
    <div className="stack">
      <TeamTabs />
      <PageHeader
        kicker={isAdmin ? 'Admin · who can sign in' : 'Your team'}
        title="Team"
        sub={headline}
        actions={
          isAdmin && !inviteOpen ? (
            <button type="button" className="btn primary" onClick={() => setInviteOpen(true)}>
              Invite people
            </button>
          ) : null
        }
      />
      {error && <ErrorBanner error={error} />}

      {inviteOpen && (
        <section className="form-section" aria-label="Invite people">
          <h2>Invite people</h2>
          <div className="fields">
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>Emails, separated by commas</span>
              <textarea className="input" rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="maria@yourcompany.com, ray@yourcompany.com" />
              {badEmail && <span className="error-text">“{badEmail}” isn’t an email address.</span>}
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
          </div>
          <p className="small muted">They get an email with a link that expires in 7 days. Signing up with it puts them on your team once a PLAN N BID admin approves them.</p>
          <div className="row-actions">
            <button type="button" className="btn primary" disabled={!canSend || busy === 'invite'} onClick={sendInvites}>
              {canSend ? `Send ${list.length} invite${list.length === 1 ? '' : 's'}` : 'Send invites'}
            </button>
            <button type="button" className="btn ghost" onClick={() => setInviteOpen(false)}>
              Cancel
            </button>
          </div>
        </section>
      )}

      <section aria-label="People">
        <Sheet right={`${counts.all}`}>People</Sheet>
        <div className="tabs" role="group" aria-label="Filter">
          {FILTERS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label}
              <span className="n">{counts[k]}</span>
            </button>
          ))}
        </div>
        {confirm && (
          <ConfirmBar
            text={
              <>
                Deactivate <b>{confirm.full_name || confirm.email}</b>? They’re signed out everywhere right away. Their past work keeps their name.
              </>
            }
            label="Deactivate"
            busy={busy === confirm.id}
            onConfirm={() => void run(confirm.id, () => deactivateMember(confirm.id), `${confirm.full_name || confirm.email} is deactivated.`).then(() => setConfirm(null))}
            onCancel={() => setConfirm(null)}
          />
        )}
        <div className="table-wrap">
          <table className="data" aria-label="Team members">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">
                  <span className="vh">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shownMembers.map((m) => {
                const me = m.id === session?.user.id;
                const lastAdmin = m.org_role === 'admin' && m.status === 'approved' && admins === 1;
                return (
                  <tr key={m.id}>
                    <td>
                      <b>{m.full_name || m.email}</b>
                      {me && <span className="small muted"> · you</span>}
                      <span className="small muted" style={{ display: 'block' }}>
                        {m.email}
                      </span>
                    </td>
                    <td>
                      {isAdmin && m.status === 'approved' && !lastAdmin ? (
                        <select
                          className="select"
                          aria-label={`Role for ${m.full_name || m.email}`}
                          value={m.org_role}
                          disabled={busy === m.id}
                          onChange={(e) => {
                            const r = e.target.value as OrgRole;
                            void run(m.id, () => setMemberRole(m.id, r), `${m.full_name || m.email} is now ${ORG_ROLE_LABELS[r]}.`);
                          }}
                        >
                          {ORG_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ORG_ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <>
                          {ORG_ROLE_LABELS[m.org_role]}
                          {lastAdmin && isAdmin && <span className="small muted" style={{ display: 'block' }}>Only admin</span>}
                        </>
                      )}
                    </td>
                    <td>{m.status === 'approved' ? <Pill tone="ok">Active</Pill> : m.status === 'pending' ? <Pill tone="attn">Awaiting approval</Pill> : <Pill tone="n">Deactivated</Pill>}</td>
                    <td className="small muted">{lastSeen(m)}</td>
                    <td className="right">
                      {isAdmin && !me && m.status === 'approved' && !lastAdmin && (
                        <button type="button" className="btn ghost" onClick={() => setConfirm(m)}>
                          Deactivate
                        </button>
                      )}
                      {isAdmin && m.status === 'suspended' && (
                        <button type="button" className="btn" disabled={busy === m.id} onClick={() => void run(m.id, () => reactivateMember(m.id), `${m.full_name || m.email} can sign in again.`)}>
                          Reactivate
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {shownInvites.map((i) => (
                <tr key={i.id}>
                  <td>
                    <b>{i.email}</b>
                  </td>
                  <td>{ORG_ROLE_LABELS[i.org_role]}</td>
                  <td>
                    <Pill tone="attn">Invited</Pill>
                  </td>
                  <td className="small muted">
                    Invited {formatDate(i.created_at)} · {daysLeft(i.expires_at) ? `expires in ${daysLeft(i.expires_at)} day${daysLeft(i.expires_at) === 1 ? '' : 's'}` : 'expired'}
                  </td>
                  <td className="right">
                    <span className="row-actions">
                      <button type="button" className="btn ghost" disabled={busy === i.id} onClick={() => void run(i.id, () => resendOrgInvite(i.id), `Sent ${i.email} a new link.`)}>
                        Resend
                      </button>
                      <button type="button" className="btn ghost" disabled={busy === i.id} onClick={() => void run(i.id, () => revokeOrgInvite(i.id), `Withdrew the invite to ${i.email}.`)}>
                        Withdraw
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
              {!shownMembers.length && !shownInvites.length && (
                <tr>
                  <td colSpan={5} className="empty">
                    Nobody here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="small muted">Every invite, role change and deactivation goes through the team admin; the database refuses anyone else.</p>
      </section>

      <div className="team-cols">
        <section aria-label="Sign-in settings">
          <Sheet right="Company-wide">Sign-in settings</Sheet>
          <div className="kv">
            <span>How people sign in</span>
            <span>Emailed link or code; a password if they set one</span>
          </div>
          <div className="kv">
            <span>Invites</span>
            <span>Expire after 7 days</span>
          </div>
          <div className="kv">
            <span>Deactivated people</span>
            <span>Lose access at once</span>
          </div>
        </section>

        <section aria-label="What each role can do">
          <Sheet right={draft ? 'Editing' : custom ? 'Changed from the defaults' : 'Defaults'}>What each role can do</Sheet>
          <table className="data matrix">
            <thead>
              <tr>
                <th scope="col">
                  <span className="vh">Permission</span>
                </th>
                {ORG_ROLES.map((r) => (
                  <th key={r} scope="col" className="c" title={ORG_ROLE_LABELS[r]}>
                    {SHORT[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TEAM_CAPABILITIES.map((c) => (
                <tr key={c.key}>
                  <td>{c.label}</td>
                  <td className="c" aria-label="Admin: yes">
                    ✓
                  </td>
                  {TEAM_ROLES.map((r) => {
                    const on = c.perms.every((p) => cur[r].includes(p));
                    const fixed = c.key === 'team';
                    return (
                      <td key={r} className="c">
                        {draft && !fixed ? (
                          <input type="checkbox" checked={on} aria-label={`${ORG_ROLE_LABELS[r]}: ${c.label}`} onChange={() => toggle(r, c.perms)} />
                        ) : (
                          <span aria-label={`${ORG_ROLE_LABELS[r]}: ${on ? 'yes' : 'no'}`}>{on ? '✓' : '—'}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {isAdmin &&
            (draft ? (
              <>
                <p className="small muted">Admin always has every permission. Only admins can invite people and change roles.</p>
                <div className="row-actions">
                  <button type="button" className="btn primary" disabled={!changed || busy === 'matrix'} onClick={() => void run('matrix', () => setRolePermissions(draft), 'Saved. Everyone in those roles has the new permissions now.').then(() => setDraft(null))}>
                    {changed ? `Save ${changed} change${changed === 1 ? '' : 's'}` : 'Save changes'}
                  </button>
                  <button type="button" className="btn ghost" onClick={() => setDraft(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn ghost" onClick={() => setDraft({ pm: ORG_ROLE_DEFAULTS.pm, purchasing: ORG_ROLE_DEFAULTS.purchasing, drafter: ORG_ROLE_DEFAULTS.drafter })}>
                    Reset to defaults
                  </button>
                </div>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => setDraft(saved)}>
                Edit permissions
              </button>
            ))}
          {!isAdmin && <p className="small muted">Admins can do everything, plus manage the team.</p>}
        </section>
      </div>
      {toast.view}
    </div>
  );
}

