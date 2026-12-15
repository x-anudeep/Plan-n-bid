import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  approveUser,
  listUsers,
  reactivateUser,
  ROLE_PERMISSIONS,
  setUserPermissions,
  setUserRole,
  suspendUser,
  toApiError,
  type Profile,
  type Role,
} from '../../lib/api';
import { ROLE_LABELS } from '../../app/shells/Shells';
import { useSession } from '../../app/session/useSession';
import { initials } from '../auth/ui';
import './admin.css';

export const PERMISSION_LABELS: Record<string, string> = {
  'project.submit': 'Submit projects',
  'proposal.create': 'Send proposals',
  'bid_request.create': 'Send bid requests',
  'ratecard.manage': 'Manage rate cards',
  'bid.submit': 'Submit bids',
  'project.assign': 'Assign projects',
  'estimate.manage': 'Takeoff and estimate',
  'po.manage': 'Purchase orders',
  'field.manage': 'Field measure and receiving',
  'prices.view': 'See prices and margins',
  'team.manage': 'Manage the team',
};
const ALL_PERMS = Object.keys(PERMISSION_LABELS);
const defaultsFor = (r: Role) => (r === 'admin' ? [] : ROLE_PERMISSIONS[r]);
const permsLabel = (p: Profile) =>
  p.role === 'admin' ? 'Everything' : p.permissions.length ? p.permissions.map((k) => PERMISSION_LABELS[k] ?? k).join(', ') : 'None';

type Tab = 'pending' | 'approved' | 'suspended' | 'all';
const TABS: [Tab, string][] = [
  ['pending', 'Waiting for approval'],
  ['approved', 'Approved'],
  ['suspended', 'Suspended'],
  ['all', 'All'],
];
type Confirm = { text: string; label: string; run: () => Promise<unknown>; done: string };

function day(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function StatusPill({ p }: { p: Profile }) {
  if (p.status === 'approved')
    return (
      <span className="tm-pill ok">
        <i aria-hidden="true">✓</i>Approved
      </span>
    );
  if (p.status === 'suspended') return <span className="tm-pill off">Suspended</span>;
  return <span className="tm-pill inv">{p.onboarded ? 'Waiting' : 'Onboarding'}</span>;
}

/** Popover with one checkbox per permission (Team page's role picker pattern). */
function PermPicker(props: { p: Profile; label: string; saveLabel: string; disabled: boolean; onSave: (perms: string[]) => void }) {
  const { p, label, saveLabel, disabled, onSave } = props;
  const [open, setOpen] = useState(false);
  const start = p.status === 'pending' ? defaultsFor(p.role) : p.permissions;
  const [draft, setDraft] = useState<string[]>(start);
  const name = p.full_name || p.email;
  return (
    <div className="tm-roles">
      <button
        type="button"
        aria-label={`${saveLabel === 'Save' ? 'Permissions' : saveLabel} for ${name}`}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          setDraft(start);
          setOpen((o) => !o);
        }}
      >
        {label} ▾
      </button>
      {open && (
        <div className="tm-pop" role="dialog" aria-label={`Permissions for ${name}`}>
          {ALL_PERMS.map((k) => (
            <label key={k}>
              <input type="checkbox" checked={draft.includes(k)} onChange={() => setDraft((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k]))} />
              {PERMISSION_LABELS[k]}
              {defaultsFor(p.role).includes(k) && <span className="small muted">(default)</span>}
            </label>
          ))}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="tm-btn primary"
              onClick={() => {
                setOpen(false);
                onSave(ALL_PERMS.filter((k) => draft.includes(k)));
              }}
            >
              {saveLabel}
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

/** What a user told us during onboarding (profile.data), as short "key: value" lines. */
function Answers({ p }: { p: Profile }) {
  const rows = Object.entries(p.data ?? {}).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length));
  const extra = [p.company_name, p.phone].filter(Boolean).join(' · ');
  if (!rows.length && !extra) return null;
  return (
    <span className="small muted" style={{ display: 'block', marginTop: 4 }}>
      {extra}
      {rows.map(([k, v]) => (
        <span key={k} style={{ display: 'block' }}>
          {k.replace(/_/g, ' ')}: {Array.isArray(v) ? v.join(', ') : String(v)}
        </span>
      ))}
    </span>
  );
}

/** Admin: approve every user, set permissions, suspend / reactivate (handoff Team.dc.html layout). */
export default function UsersPage() {
  const { user } = useSession();
  const [users, setUsers] = useState<Profile[] | null>(null);
  const [tab, setTab] = useState<Tab>('pending');
  const [role, setRole] = useState<Role | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const load = useCallback(async () => {
    try {
      setUsers(await listUsers());
      setError(null);
    } catch (e) {
      setError(toApiError(e).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const byRole = useMemo(() => (users ?? []).filter((u) => !role || u.role === role), [users, role]);
  const count = (t: Tab) => byRole.filter((u) => t === 'all' || u.status === t).length;
  const shown = byRole
    .filter((u) => tab === 'all' || u.status === tab)
    // Waiting list: people who finished onboarding first, oldest first.
    .sort((a, b) =>
      tab === 'pending' ? Number(b.onboarded) - Number(a.onboarded) || a.created_at.localeCompare(b.created_at) : 0,
    );

  async function act(id: string, run: () => Promise<unknown>, done: string) {
    setBusy(id);
    setError(null);
    setToast(null);
    try {
      await run();
      setToast(done);
      setConfirm(null);
      await load();
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(null);
    }
  }

  if (!users) {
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
            Loading users…
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="tm">
      <div className="tm-head">
        <div>
          <div className="kicker">Admin · who can use Plan-n-Bid</div>
          <h1 className="disp">Users</h1>
          <p className="muted">
            {count('pending')} waiting for approval · {count('approved')} approved · new accounts can do nothing until you approve them.
          </p>
        </div>
        <label className="tm-field" style={{ minWidth: 180 }}>
          <span className="small muted">Role</span>
          <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role | '')} aria-label="Filter by role">
            <option value="">All roles</option>
            {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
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

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Filter by status">
        {TABS.map(([k, n]) => (
          <button key={k} type="button" className="tm-seg" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {n}
            <span className="c">{count(k)}</span>
          </button>
        ))}
      </div>

      {confirm && (
        <div className="tm-warn" role="alertdialog" aria-label={confirm.text}>
          <span style={{ flex: '1 1 300px' }}>
            <b>{confirm.text}</b>
          </span>
          <button type="button" className="tm-btn" disabled={busy !== null} onClick={() => void act('confirm', confirm.run, confirm.done)}>
            {confirm.label}
          </button>
          <button type="button" className="tm-link" onClick={() => setConfirm(null)}>
            Cancel
          </button>
        </div>
      )}

      <div style={{ overflowX: 'auto' }}>
        <table className="tm-tt" aria-label="Users">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">Permissions</th>
              <th scope="col">Joined</th>
              <th scope="col">
                <span className="vh">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const isMe = p.id === user?.id;
              const name = p.full_name || p.email.split('@')[0]!;
              const locked = isMe || p.role === 'admin';
              return (
                <tr key={p.id} className={p.status === 'suspended' ? 'off' : ''}>
                  <td>
                    <span className="tm-who">
                      <span className="tm-av" aria-hidden="true">
                        {initials(p.full_name || p.email)}
                      </span>
                      <span>
                        <b>{name}</b>
                        {isMe && <span className="muted"> (you)</span>}
                        <span className="small muted" style={{ display: 'block' }}>
                          {p.email}
                        </span>
                        <Answers p={p} />
                      </span>
                    </span>
                  </td>
                  <td>
                    {locked ? (
                      ROLE_LABELS[p.role]
                    ) : (
                      <select
                        className="select"
                        value={p.role}
                        disabled={busy !== null}
                        aria-label={`Role for ${name}`}
                        onChange={(e) => {
                          const r = e.target.value as Exclude<Role, 'admin'>;
                          setToast(null);
                          setConfirm({
                            text: `Make ${name} a ${ROLE_LABELS[r].toLowerCase()}? Their permissions reset to that role’s defaults.`,
                            label: 'Change role',
                            run: () => setUserRole(p.id, r),
                            done: `${name} is now a ${ROLE_LABELS[r].toLowerCase()}.`,
                          });
                        }}
                      >
                        {(['client', 'vendor', 'supplier'] as const).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>
                    <StatusPill p={p} />
                  </td>
                  <td style={{ minWidth: 180 }}>
                    {p.role === 'admin' || p.status === 'pending' ? (
                      <span className="small muted">{p.role === 'admin' ? 'Everything' : `Default: ${defaultsFor(p.role).map((k) => PERMISSION_LABELS[k]).join(', ')}`}</span>
                    ) : (
                      <PermPicker
                        p={p}
                        label={permsLabel(p)}
                        saveLabel="Save"
                        disabled={busy !== null}
                        onSave={(perms) => void act(p.id, () => setUserPermissions(p.id, perms), `Saved permissions for ${name}.`)}
                      />
                    )}
                  </td>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>
                    {day(p.created_at)}
                  </td>
                  <td className="keep" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {!locked && p.status === 'pending' && (
                      <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                        <button
                          type="button"
                          className="tm-btn primary"
                          disabled={busy !== null}
                          onClick={() => void act(p.id, () => approveUser(p.id), `${name} is approved. We emailed them.`)}
                        >
                          Approve
                        </button>
                        <PermPicker
                          p={p}
                          label="With…"
                          saveLabel="Approve"
                          disabled={busy !== null}
                          onSave={(perms) => void act(p.id, () => approveUser(p.id, perms), `${name} is approved with your permissions. We emailed them.`)}
                        />
                      </span>
                    )}
                    {!locked && p.status === 'approved' && (
                      <button
                        type="button"
                        className="tm-link"
                        onClick={() => {
                          setToast(null);
                          setConfirm({
                            text: `Suspend ${name}? They lose access right away and we email them.`,
                            label: 'Suspend',
                            run: () => suspendUser(p.id),
                            done: `${name} is suspended.`,
                          });
                        }}
                      >
                        Suspend
                      </button>
                    )}
                    {!locked && p.status === 'suspended' && (
                      <button type="button" className="tm-link" disabled={busy !== null} onClick={() => void act(p.id, () => reactivateUser(p.id), `${name} has access again.`)}>
                        Reactivate
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={6} className="muted">
                  {tab === 'pending' ? 'Nobody is waiting for approval.' : 'No one here.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Buttons follow permissions, but the database enforces them: a user without “Send proposals” can’t send one even with a crafted request.
      </p>
    </div>
  );
}
