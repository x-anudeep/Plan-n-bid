import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROLE_LABELS } from '../../app/permissions';
import { useSession } from '../../app/session/useSession';
import { ErrorBanner, errorMessage, formatMoney } from '../projects/ui';
import { onboardingApi, type Group, type Preview, type Seat } from './api';
import { CUSTOMER_TYPE_LABELS } from './QuestionFields';

const BUSINESS_LABELS: Record<string, string> = {
  fabricator: 'Fabricator / manufacturer',
  installer: 'Installer / erector',
  fabricate_install: 'Fabricate and install',
  distributor: 'Distributor / supplier',
};

const PERMISSION_WORDS: Record<string, string> = {
  'projects.manage': 'see all projects and assign them',
  takeoff_estimate: 'do takeoffs and estimates',
  'quotations.send': 'send quotations',
  bids_pos: 'handle bids and purchase orders',
  detailing_receiving: 'detail and receive material',
  'prices.view': 'see prices',
  'team.manage': 'manage the team and company setup',
};

const roleName = (k: string) => ROLE_LABELS[k] ?? k;
const roleList = (keys: string[]) => keys.map(roleName).join(' + ');

function listWords(xs: string[]) {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

function SeatLine({ s }: { s: Seat }) {
  return (
    <li>
      <div className="grow">
        <div className="title">{s.name ?? <span className="muted">Unnamed seat</span>}</div>
        <div className="meta">
          {roleList(s.role_keys)}
          {s.email ? ` · ${s.email}` : ' · add an email later to invite'}
        </div>
      </div>
    </li>
  );
}

/** Review: the generated setup in plain words, the diff on re-runs, and "Apply and send invites". */
export function Review({ groups, onEdit, onBack }: { groups: Group[]; onEdit: (group: string) => void; onBack: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const { refresh } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    onboardingApi.preview().then(setPreview, (e) => setError(errorMessage(e)));
  }, []);

  async function apply() {
    setApplying(true);
    setError(null);
    try {
      await onboardingApi.apply();
      await refresh();
      navigate('/home', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      setApplying(false);
    }
  }

  if (error && !preview) return <ErrorBanner error={error} />;
  if (!preview) return <p className="muted">Building your setup…</p>;

  const { config, diff, missing } = preview;
  const enabledRoles = config.roles.filter((r) => r.enabled && r.key !== 'supplier');
  const withEmail = config.seats.filter((s) => s.email).length;
  const s = config.settings as Record<string, unknown>;
  const restricted = s.restricted_projects as { enabled: boolean; allowed_roles: string[] } | null;
  const groupOf = (key: string) => groups.find((g) => g.question_keys.includes(key as never));

  return (
    <section className="ob-review" aria-label="Review">
      {missing.length > 0 && (
        <div className="banner banner--error" role="alert">
          <span>
            A few answers are missing:{' '}
            {missing.map((k, i) => (
              <span key={k}>
                {i > 0 && ', '}
                <button type="button" className="linkish" onClick={() => onEdit(groupOf(k)?.key ?? groups[0]!.key)}>
                  {groupOf(k)?.label ?? k}
                </button>
              </span>
            ))}
          </span>
        </div>
      )}

      {!diff.first_apply && (
        <div className="form-section ob-diff">
          <h2>What changes</h2>
          {!diff.has_changes ? (
            <p className="muted">Nothing. Your setup already matches these answers.</p>
          ) : (
            <ul>
              {diff.seats.new.length > 0 && <li>{diff.seats.new.length} new login{diff.seats.new.length === 1 ? '' : 's'}: {diff.seats.new.map((x) => x.name ?? roleList(x.role_keys)).join(', ')}</li>}
              {diff.seats.removed.length > 0 && <li>{diff.seats.removed.length} planned login{diff.seats.removed.length === 1 ? '' : 's'} dropped (not yet invited)</li>}
              {diff.roles.added.concat(diff.roles.enabled).length > 0 && <li>Roles turned on: {listWords(diff.roles.added.concat(diff.roles.enabled).map(roleName))}</li>}
              {diff.roles.disabled.length > 0 && <li>Roles turned off: {listWords(diff.roles.disabled.map(roleName))}</li>}
              {diff.permissions.granted.map((p) => (
                <li key={`g-${p.role}-${p.permission}`}>
                  {roleName(p.role)} can now {PERMISSION_WORDS[p.permission] ?? p.permission}
                </li>
              ))}
              {diff.permissions.revoked.map((p) => (
                <li key={`r-${p.role}-${p.permission}`}>
                  {roleName(p.role)} can no longer {PERMISSION_WORDS[p.permission] ?? p.permission}
                </li>
              ))}
              {diff.settings.length > 0 && <li>Settings changed: {diff.settings.map((x) => x.key.replace(/_/g, ' ')).join(', ')}</li>}
              {diff.custom_fields.added.length > 0 && <li>New project fields: {diff.custom_fields.added.join(', ')}</li>}
              {diff.trades.added.concat(diff.trades.enabled).length > 0 && <li>Trades added: {diff.trades.added.concat(diff.trades.enabled).join(', ')}</li>}
              {diff.trades.disabled.length > 0 && <li>Trades removed: {diff.trades.disabled.join(', ')}</li>}
            </ul>
          )}
          {diff.roles.kept_in_use.length > 0 && (
            <p className="muted">
              Kept on because people already have them: {listWords(diff.roles.kept_in_use.map((k) => `${roleName(k.key)} (${k.users})`))}. Remove those roles
              from people on the Team page first.
            </p>
          )}
        </div>
      )}

      <div className="form-section">
        <h2>
          You&apos;ll have {config.seats.length} login{config.seats.length === 1 ? '' : 's'} besides yours
        </h2>
        {config.seats.length ? (
          <ul className="rows">
            {config.seats.map((seat, i) => (
              <SeatLine key={i} s={seat} />
            ))}
          </ul>
        ) : (
          <p className="muted">No other people yet. You can invite them from Team later.</p>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          {withEmail > 0
            ? `${withEmail} invite${withEmail === 1 ? '' : 's'} will be emailed when you apply.`
            : 'Nobody has an email yet, so no invites will be sent.'}
          {diff.seats.existing_users.length > 0 && ` ${diff.seats.existing_users.length} already have a login.`}
        </p>
      </div>

      <div className="form-section">
        <h2>Roles and what each can do</h2>
        <ul className="ob-roles">
          {enabledRoles.map((r) => (
            <li key={r.key}>
              <strong>{r.label}</strong> can {listWords((config.permissions[r.key] ?? []).map((p) => PERMISSION_WORDS[p] ?? p)) || 'not do anything yet'}.
            </li>
          ))}
        </ul>
        {config.roles.some((r) => !r.enabled && r.key !== 'supplier') && (
          <p className="muted">
            Not used: {listWords(config.roles.filter((r) => !r.enabled && r.key !== 'supplier').map((r) => r.label))}.
          </p>
        )}
      </div>

      <div className="form-section">
        <h2>Settings</h2>
        <dl className="ob-settings">
          <dt>Company</dt>
          <dd>
            {config.tenant.name ?? '—'} {config.tenant.email_domain && <span className="muted">({config.tenant.email_domain})</span>}
          </dd>
          {typeof s.business_kind === 'string' && (
            <>
              <dt>Business</dt>
              <dd>
                {BUSINESS_LABELS[s.business_kind] ?? s.business_kind}
                {s.manufacturing === 'outside' ? `, manufactured by ${String(s.manufacturer_name ?? 'an outside shop')}` : s.manufacturing === 'in_house' ? ', manufactured in-house' : ''}
              </dd>
            </>
          )}
          <dt>Portals</dt>
          <dd>
            Staff app{(s.portals as { customer?: boolean } | undefined)?.customer === false ? ' only (customer portal off)' : ' + customer portal'}
          </dd>
          <dt>Sign-in</dt>
          <dd>
            {config.tenant.sso_provider === 'microsoft' ? 'Microsoft 365' : config.tenant.sso_provider === 'google' ? 'Google Workspace' : 'Email link only'}
            {config.tenant.sso_provider && config.tenant.email_link_enabled && ', plus email links'}
          </dd>
          <dt>Trades</dt>
          <dd>{listWords(config.trades.filter((t) => t.enabled).map((t) => t.label)) || '—'}</dd>
          <dt>Quotations</dt>
          <dd>Valid for {String(s.quotation_validity_days)} days</dd>
          <dt>Uploads</dt>
          <dd>Up to {String(s.upload_limit_mb)} MB per file</dd>
          {s.po_approval_limit != null && (
            <>
              <dt>Purchase orders</dt>
              <dd>
                Above {formatMoney(Number(s.po_approval_limit))} need {roleName(String(s.po_approver_role))} approval
              </dd>
            </>
          )}
          {Array.isArray(s.customer_personas) && (
            <>
              <dt>Customers</dt>
              <dd>{listWords((s.customer_personas as string[]).map((c) => CUSTOMER_TYPE_LABELS[c] ?? c))}</dd>
            </>
          )}
          {restricted && (
            <>
              <dt>Restricted projects</dt>
              <dd>{restricted.enabled ? `Yes — only ${listWords(restricted.allowed_roles.map(roleName))} can open their files` : 'Not taken'}</dd>
            </>
          )}
          {config.custom_fields.length > 0 && (
            <>
              <dt>Extra project fields</dt>
              <dd>{config.custom_fields.map((f) => `${f.label}${f.required ? ' (required)' : ''}`).join(', ')}</dd>
            </>
          )}
        </dl>
      </div>

      {error && <ErrorBanner error={error} />}
      <div className="form-actions ob-nav">
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn primary" disabled={!preview.ready || applying || (!diff.first_apply && !diff.has_changes)} onClick={() => void apply()}>
          {applying ? 'Applying…' : 'Apply and send invites'}
        </button>
      </div>
    </section>
  );
}
