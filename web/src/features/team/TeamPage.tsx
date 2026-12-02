import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { isApiError } from '../../app/api/errors';
import { DEFAULT_ROLE_PERMISSIONS } from '../../app/permissions';
import { useSession } from '../../app/session/useSession';
import {
  PERMISSION_ROWS,
  ROLE_ORDER,
  ROLE_SHORT,
  roleName,
  sortRoles,
  teamApi,
  type Person,
  type PersonStatus,
  type RoleMatrix,
  type TeamSettings,
} from './api';
import './team.css';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const msg = (e: unknown) => (isApiError(e) ? e.message : 'Something went wrong. Try again.');
const initials = (p: Person) =>
  (p.name || p.email.split('@')[0]!)
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
const rolesLabel = (roles: string[]) => sortRoles(roles).map(roleName).join(' + ') || '—';

function lastSeen(p: Person): string {
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (p.status === 'invited') {
    const left = p.expires_at ? Math.ceil((new Date(p.expires_at).getTime() - Date.now()) / 86_400_000) : null;
    const exp = p.expired || (left !== null && left <= 0) ? ' · expired' : left !== null && left <= 2 ? ` · expires in ${left} day${left === 1 ? '' : 's'}` : '';
    return `Invited ${p.invited_at ? day(p.invited_at) : ''}${exp}`;
  }
  if (p.status === 'deactivated') return 'Deactivated';
  if (!p.last_sign_in_at) return 'Never signed in';
  const d = new Date(p.last_sign_in_at);
  const today = new Date();
  const yest = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return `Today, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return day(p.last_sign_in_at);
}

// ---------------------------------------------------------------------------------

/** Team (admin only; the route is wrapped in RequirePermission team.manage). */
export default function TeamPage() {
  const { user } = useSession();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [matrix, setMatrix] = useState<RoleMatrix | null>(null);
  const [settings, setSettings] = useState<TeamSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | PersonStatus>('all');
  const [inviting, setInviting] = useState(false);
  const [confirm, setConfirm] = useState<Person | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, m, s] = await Promise.all([teamApi.people(), teamApi.roles(), teamApi.settings()]);
      setPeople(p);
      setMatrix(m);
      setSettings(s);
      setError(null);
    } catch (e) {
      setError(msg(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const roleKeys = useMemo(() => sortRoles(Object.keys(matrix ?? {}).filter((r) => r !== 'supplier')), [matrix]);
  const count = (k: 'all' | PersonStatus) => (people ?? []).filter((p) => k === 'all' || p.status === k).length;
  const activeAdmins = (people ?? []).filter((p) => p.kind === 'user' && p.status === 'active' && p.roles.includes('admin')).length;

  async function act(key: string, fn: () => Promise<unknown>, done: string) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      setToast(done);
      setConfirm(null);
      await load();
    } catch (e) {
      setError(msg(e));
      setToast(null);
    } finally {
      setBusy(null);
    }
  }

  if (!people || !matrix || !settings) {
    return (
      <div className="tm">
        {error ? (
          <div className="tm-error" role="alert">
            {error}{' '}
            <button type="button" className="tm-link" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : (
          <p className="muted" role="status">
            Loading the team…
          </p>
        )}
      </div>
    );
  }

  const domain = settings.email_domain;
  const shown = people.filter((p) => filter === 'all' || p.status === filter);

  return (
    <div className="tm">
      <div className="tm-head">
        <div>
          <div className="kicker">Admin · who can sign in</div>
          <h1 className="disp">Team</h1>
          <p className="muted">
            {count('active')} people can sign in · {count('invited')} invites pending · only invited people get in.
          </p>
        </div>
        <button
          type="button"
          className="tm-btn primary"
          onClick={() => {
            setInviting(true);
            setToast(null);
          }}
        >
          Invite people
        </button>
      </div>

      {toast && (
        <div className="tm-toast" role="status">
          {toast}
        </div>
      )}
      {error && (
        <div className="tm-error" role="alert">
          {error}
        </div>
      )}

      {inviting && (
        <InvitePanel
          roleKeys={roleKeys}
          settings={settings}
          onClose={() => setInviting(false)}
          onSent={async (emails, roles) => {
            await teamApi.invite(emails, roles);
            setInviting(false);
            setToast(`Sent ${emails.length} invite${emails.length === 1 ? '' : 's'} as ${rolesLabel(roles)}. They’ll show as Invited until they sign in.`);
            await load();
          }}
        />
      )}

      <div className="tm-grid">
        <section style={{ minWidth: 0 }} aria-label="People">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }} role="group" aria-label="Filter">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['invited', 'Invited'],
                ['deactivated', 'Deactivated'],
              ] as const
            ).map(([k, n]) => (
              <button key={k} type="button" className="tm-seg" aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {n}
                <span className="c">{count(k)}</span>
              </button>
            ))}
          </div>

          {confirm && (
            <div className="tm-warn" role="alertdialog" aria-label={`Deactivate ${confirm.name}?`} style={{ marginBottom: 12 }}>
              <span style={{ flex: '1 1 300px' }}>
                <b>Deactivate {confirm.name || confirm.email}?</b> They’re signed out everywhere right away. Their past work keeps their name.
              </span>
              <button
                type="button"
                className="tm-btn"
                disabled={busy === confirm.id}
                onClick={() => void act(confirm.id, () => teamApi.deactivate(confirm.id), `${confirm.name || confirm.email} is deactivated and signed out everywhere.`)}
              >
                Deactivate
              </button>
              <button type="button" className="tm-link" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          )}

          <div style={{ overflowX: 'auto' }}>
            <table className="tm-tt" aria-label="People">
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
                {shown.map((p) => {
                  const isMe = p.kind === 'user' && p.id === user?.id;
                  const lastAdmin = p.kind === 'user' && p.status === 'active' && p.roles.includes('admin') && activeAdmins <= 1;
                  const name = p.name || p.email.split('@')[0]!;
                  return (
                    <tr key={`${p.kind}:${p.id}`} className={p.status === 'deactivated' ? 'off' : ''}>
                      <td>
                        <span className="tm-who">
                          <span className="tm-av" aria-hidden="true">
                            {initials(p)}
                          </span>
                          <span>
                            <b>{name}</b>
                            {isMe && <span className="muted"> (you)</span>}
                            <span className="small muted" style={{ display: 'block' }}>
                              {p.email} · {p.sign_in_method === 'sso' ? 'Company account' : 'Email link'}
                            </span>
                          </span>
                        </span>
                      </td>
                      <td>
                        {p.kind === 'invite' ? (
                          <span>{rolesLabel(p.roles)}</span>
                        ) : (
                          <RolePicker
                            person={p}
                            roleKeys={roleKeys}
                            disabled={p.status === 'deactivated' || busy === p.id}
                            lockAdmin={lastAdmin}
                            onSave={(roles) => act(p.id, () => teamApi.setRoles(p.id, roles), `${name} is now ${rolesLabel(roles)}.`)}
                          />
                        )}
                      </td>
                      <td>
                        <StatusPill status={p.status} />
                      </td>
                      <td className="small muted" style={{ minWidth: 110 }}>
                        {lastSeen(p)}
                      </td>
                      <td className="keep" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {p.kind === 'invite' && (
                          <>
                            <button type="button" className="tm-link" disabled={busy === p.id} onClick={() => void act(p.id, () => teamApi.resend(p.id), `Invite resent to ${p.email}.`)}>
                              Resend
                            </button>
                            <button type="button" className="tm-link" disabled={busy === p.id} onClick={() => void act(p.id, () => teamApi.cancel(p.id), `Invite to ${p.email} cancelled.`)}>
                              Cancel invite
                            </button>
                          </>
                        )}
                        {p.kind === 'user' && p.status === 'active' && !lastAdmin && !isMe && (
                          <button
                            type="button"
                            className="tm-link"
                            onClick={() => {
                              setConfirm(p);
                              setToast(null);
                            }}
                          >
                            Deactivate
                          </button>
                        )}
                        {p.kind === 'user' && p.status === 'deactivated' && (
                          <button type="button" className="tm-link" disabled={busy === p.id} onClick={() => void act(p.id, () => teamApi.reactivate(p.id), `${name} can sign in again.`)}>
                            Reactivate
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!shown.length && (
                  <tr>
                    <td colSpan={5} className="muted">
                      No one here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ margin: '10px 0 0' }}>
            Every invite, role change and deactivation is recorded with who did it and when.
            {domain ? ` ${domain} addresses use the company account once single sign-on is set up; others get an email link.` : ''}
          </p>
        </section>

        <aside style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <SettingsCard
            settings={settings}
            onToggleLink={() =>
              void act(
                'settings',
                async () => setSettings(await teamApi.patchSettings({ email_link_enabled: !settings.email_link_enabled })),
                settings.email_link_enabled ? 'Email links are off. Only company accounts can sign in.' : 'Email links are on for people without a company account.',
              )
            }
            busy={busy === 'settings'}
          />
          <PermissionsCard
            matrix={matrix}
            roleKeys={roleKeys}
            people={people}
            onSave={async (changes) => {
              for (const [role, perms] of changes) await teamApi.setPermissions(role, perms);
              const n = changes.reduce((acc, [role, perms]) => acc + diffCount(matrix[role] ?? [], perms), 0);
              setToast(`Saved ${n} permission change${n === 1 ? '' : 's'}. They apply the next time each person loads a page.`);
              await load();
            }}
          />
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------

function StatusPill({ status }: { status: PersonStatus }) {
  if (status === 'active')
    return (
      <span className="tm-pill ok">
        <i aria-hidden="true">✓</i>Active
      </span>
    );
  if (status === 'invited')
    return (
      <span className="tm-pill inv">
        <i aria-hidden="true">■</i>Invited
      </span>
    );
  return (
    <span className="tm-pill off">
      <i aria-hidden="true">–</i>Deactivated
    </span>
  );
}

function RolePicker(props: { person: Person; roleKeys: string[]; disabled: boolean; lockAdmin: boolean; onSave: (roles: string[]) => Promise<void> }) {
  const { person, roleKeys, disabled, lockAdmin, onSave } = props;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(person.roles);
  const label = rolesLabel(person.roles);
  return (
    <div className="tm-roles">
      <button
        type="button"
        aria-label={`Roles for ${person.name || person.email}: ${label}`}
        aria-expanded={open}
        disabled={disabled}
        title={lockAdmin ? 'The last active admin stays an admin.' : undefined}
        onClick={() => {
          setDraft(person.roles);
          setOpen((o) => !o);
        }}
      >
        {label} ▾
      </button>
      {open && (
        <div className="tm-pop" role="dialog" aria-label={`Change roles for ${person.name || person.email}`}>
          {roleKeys.map((k) => {
            const locked = k === 'admin' && lockAdmin;
            return (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={draft.includes(k)}
                  disabled={locked}
                  onChange={() => setDraft((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k]))}
                />
                {roleName(k)}
                {locked && <span className="small muted">(last admin)</span>}
              </label>
            );
          })}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="tm-btn primary"
              disabled={!draft.length || sortRoles(draft).join() === sortRoles(person.roles).join()}
              onClick={() => {
                setOpen(false);
                void onSave(sortRoles(draft));
              }}
            >
              Save
            </button>
            <button type="button" className="tm-link" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function InvitePanel(props: {
  roleKeys: string[];
  settings: TeamSettings;
  onClose: () => void;
  onSent: (emails: string[], roles: string[]) => Promise<void>;
}) {
  const { roleKeys, settings, onClose, onSent } = props;
  const [text, setText] = useState('');
  const [roles, setRoles] = useState<string[]>(['pm']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const words = text.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const emails = [...new Set(words.filter((x) => EMAIL_RE.test(x)).map((x) => x.toLowerCase()))];
  const badWords = words.filter((x) => !EMAIL_RE.test(x));
  const domain = settings.email_domain;
  const other = domain ? emails.filter((e) => !e.endsWith(`@${domain}`)) : [];
  const can = emails.length > 0 && roles.length > 0 && badWords.length === 0 && !busy && (settings.email_link_enabled || other.length === 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!can) return;
    setBusy(true);
    setError(null);
    try {
      await onSent(emails, sortRoles(roles));
    } catch (err) {
      setError(msg(err));
      setBusy(false);
    }
  }

  return (
    <form className="tm-invite" aria-label="Invite people" onSubmit={submit}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <b style={{ fontSize: 18 }}>Invite people</b>
        <button type="button" className="tm-link" onClick={onClose}>
          Cancel
        </button>
      </div>
      <label className="tm-field">
        Emails, separated by commas
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={`maria.l@${domain ?? 'company.com'}, ray.d@${domain ?? 'company.com'}`} />
      </label>
      {badWords.length > 0 && <div className="tm-warn">{badWords.join(', ')} {badWords.length === 1 ? 'isn’t an email address' : 'aren’t email addresses'}.</div>}
      {other.length > 0 && (
        <div className="tm-warn">
          {settings.email_link_enabled
            ? `${other.join(', ')} ${other.length === 1 ? 'isn’t' : 'aren’t'} a ${domain} address, so ${other.length === 1 ? 'it' : 'they'} will sign in with an email link.`
            : `${other.join(', ')} ${other.length === 1 ? 'isn’t' : 'aren’t'} a ${domain} address. Turn on email links to invite people outside the company.`}
        </div>
      )}
      <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="tm-field">Roles (one person can have several)</legend>
        <div className="tm-checks">
          {roleKeys.map((k) => (
            <label key={k} className={`tm-check${roles.includes(k) ? ' on' : ''}`}>
              <input type="checkbox" checked={roles.includes(k)} onChange={() => setRoles((r) => (r.includes(k) ? r.filter((x) => x !== k) : [...r, k]))} />
              {roleName(k)}
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <div className="tm-error" role="alert">
          {error}
        </div>
      )}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="submit" className="tm-btn primary" aria-disabled={!can} disabled={busy}>
          {emails.length ? `Send ${emails.length} invite${emails.length === 1 ? '' : 's'}` : 'Send invites'}
        </button>
        <span className="small muted">They get an email with a link that expires in 7 days.</span>
      </div>
    </form>
  );
}

function SettingsCard({ settings, onToggleLink, busy }: { settings: TeamSettings; onToggleLink: () => void; busy: boolean }) {
  const provider = settings.sso_provider === 'microsoft' ? 'Microsoft 365' : settings.sso_provider === 'google' ? 'Google Workspace' : 'Not set up yet';
  return (
    <section className="tm-card" aria-label="Sign-in settings">
      <div className="tm-card-head">
        <b>Sign-in settings</b>
        <span className="mono small muted">Company-wide</span>
      </div>
      <div style={{ marginTop: 8 }}>
        <div className="tm-kv">
          <span>Company accounts</span>
          <b>{provider}</b>
        </div>
        <div className="tm-kv">
          <span>Allowed domain</span>
          <b>{settings.email_domain ?? '—'}</b>
        </div>
        <div className="tm-kv">
          <span>Email link for others</span>
          <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
            <input type="checkbox" checked={settings.email_link_enabled} disabled={busy} onChange={onToggleLink} aria-label="Email link for others" />
            {settings.email_link_enabled ? 'On' : 'Off'}
          </label>
        </div>
        <div className="tm-kv">
          <span>Office computers</span>
          <b>Stay signed in {settings.session_office_days} days</b>
        </div>
        <div className="tm-kv">
          <span>Shop tablets</span>
          <b>Sign out after {settings.session_tablet_idle_min} min idle</b>
        </div>
        <div className="tm-kv">
          <span>Two-step verification</span>
          <b>{settings.sso_provider ? `From ${settings.sso_provider === 'microsoft' ? 'Microsoft' : 'Google'}` : '—'}</b>
        </div>
      </div>
    </section>
  );
}

const diffCount = (a: string[], b: string[]) => a.filter((x) => !b.includes(x)).length + b.filter((x) => !a.includes(x)).length;

function PermissionsCard(props: { matrix: RoleMatrix; roleKeys: string[]; people: Person[]; onSave: (changes: [string, string[]][]) => Promise<void> }) {
  const { matrix, roleKeys, people, onSave } = props;
  const [draft, setDraft] = useState<RoleMatrix | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = draft !== null;
  const cur = draft ?? matrix;
  const cols = roleKeys.filter((r) => ROLE_ORDER.includes(r) || r in matrix);

  const isDefault = cols.every((r) => {
    const d = [...(DEFAULT_ROLE_PERMISSIONS[r] ?? [])].sort().join();
    return (matrix[r] ?? []).slice().sort().join() === d;
  });

  const changes: { role: string; perm: string; on: boolean }[] = [];
  if (draft) {
    for (const r of cols) {
      for (const { key } of PERMISSION_ROWS) {
        const was = (matrix[r] ?? []).includes(key);
        const now = (draft[r] ?? []).includes(key);
        if (was !== now) changes.push({ role: r, perm: key, on: now });
      }
    }
  }
  const holders = (role: string) => people.filter((p) => p.kind === 'user' && p.status !== 'deactivated' && p.roles.includes(role)).map((p) => p.name || p.email);
  const locked = (role: string, perm: string) => role === 'admin' || perm === 'team.manage';

  function toggle(role: string, perm: string) {
    if (!draft || locked(role, perm)) return;
    const has = (draft[role] ?? []).includes(perm);
    setDraft({ ...draft, [role]: has ? draft[role]!.filter((x) => x !== perm) : [...(draft[role] ?? []), perm] });
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const roles = [...new Set(changes.map((c) => c.role))];
      await onSave(roles.map((r) => [r, [...(draft[r] ?? [])].sort()]));
      setDraft(null);
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="tm-card" aria-label="What each role can do">
      <div className="tm-card-head">
        <b>What each role can do</b>
        {editing ? (
          <span className="mono small muted">Editing</span>
        ) : (
          <button type="button" className="tm-link" onClick={() => setDraft(JSON.parse(JSON.stringify(matrix)) as RoleMatrix)}>
            Edit permissions
          </button>
        )}
      </div>
      {!isDefault && !editing && (
        <p className="small" style={{ margin: '6px 0 0', color: 'var(--orange-ink)' }}>
          Changed from the defaults.
        </p>
      )}
      <div style={{ overflowX: 'auto' }}>
        <table className="tm-perm">
          <thead>
            <tr>
              <th scope="col">
                <span className="vh">Permission</span>
              </th>
              {cols.map((r) => (
                <th key={r} scope="col" title={roleName(r)}>
                  {ROLE_SHORT[r] ?? r}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSION_ROWS.map(({ key, label }) => (
              <tr key={key}>
                <td>{label}</td>
                {cols.map((r) => {
                  const on = (cur[r] ?? []).includes(key);
                  const chg = editing && on !== (matrix[r] ?? []).includes(key);
                  return (
                    <td key={r} className={`${editing ? '' : on ? 'yes' : 'no'}${chg ? ' chg' : ''}`}>
                      {editing ? (
                        <input type="checkbox" aria-label={`${label} for ${roleName(r)}`} checked={on} disabled={locked(r, key)} onChange={() => toggle(r, key)} />
                      ) : on ? (
                        <span aria-label="Yes">✓</span>
                      ) : (
                        <span aria-label="No">–</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing ? (
        <>
          <p className="small muted" style={{ margin: '10px 0 0' }}>
            Admin always has every permission. Only Admin can invite people and change roles.
          </p>
          {changes.length > 0 && (
            <div className="tm-changes" aria-label="Changes to review">
              <b style={{ fontSize: 14 }}>
                Review {changes.length} change{changes.length === 1 ? '' : 's'} before saving
              </b>
              {changes.map((c) => {
                const who = holders(c.role);
                const label = PERMISSION_ROWS.find((p) => p.key === c.perm)!.label.toLowerCase();
                return (
                  <div key={`${c.role}:${c.perm}`} className="small" style={{ marginTop: 6 }}>
                    <span style={{ color: c.on ? 'var(--green)' : 'var(--orange-ink)', fontWeight: 600 }}>{c.on ? 'Allow' : 'Remove'}</span> {roleName(c.role)}: {label}
                    <span className="muted" style={{ display: 'block' }}>
                      {who.length ? `Affects ${who.join(', ')}` : 'No one has this role yet'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {error && (
            <div className="tm-error" role="alert" style={{ marginTop: 10 }}>
              {error}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
            <button type="button" className="tm-btn primary" aria-disabled={!changes.length || busy} disabled={!changes.length || busy} onClick={() => void save()}>
              {changes.length ? `Save ${changes.length} change${changes.length === 1 ? '' : 's'}` : 'Save changes'}
            </button>
            <button type="button" className="tm-link" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="tm-link"
              onClick={() => setDraft(Object.fromEntries(cols.map((r) => [r, [...(DEFAULT_ROLE_PERMISSIONS[r] ?? [])]])) as RoleMatrix)}
            >
              Reset to defaults
            </button>
          </div>
        </>
      ) : (
        <p className="small muted" style={{ margin: '10px 0 0' }}>
          Admins can do everything, plus manage the team. Every change is recorded.
        </p>
      )}
    </section>
  );
}
