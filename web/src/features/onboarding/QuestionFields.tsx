import { useState, type ReactNode } from 'react';
import { ROLE_LABELS } from '../../app/permissions';
import type { AnswerMap, FieldType, Job, QuestionKey, StaffRole } from './api';

export const JOB_LABELS: Record<Job, string> = {
  estimating: 'Estimating',
  project_management: 'Project management',
  purchasing: 'Purchasing',
  detailing: 'Detailing',
  sales: 'Sales',
};
const JOBS = Object.keys(JOB_LABELS) as Job[];
const STAFF_ROLES: StaffRole[] = ['admin', 'pm', 'estimator', 'purchasing', 'detailer', 'sales'];
export const TRADE_LABELS: Record<string, string> = {
  stairs: 'Stairs',
  railings: 'Railings',
  windows: 'Windows',
  ladders: 'Ladders',
  misc_metals: 'Misc metals',
};
export const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  gc: 'General contractors',
  erector: 'Erectors',
  owner: 'Owners',
  architect_engineer: 'Architects / engineers',
  other: 'Other',
};
const FIELD_TYPE_LABELS: Record<FieldType, string> = { text: 'Text', number: 'Number', date: 'Date', select: 'List', bool: 'Yes / no' };

/** What a question shows before it has been answered. */
export const DEFAULTS: { [K in QuestionKey]: AnswerMap[K] } = {
  company: { name: '', email_domain: '' },
  business: { kind: 'fabricator', manufacturing: 'in_house', manufacturer_name: null },
  portals: { customer: true, supplier: false },
  sign_in: { provider: 'microsoft', email_link: true },
  trades: { keys: [], other: [] },
  team_size: { estimating: 0, project_management: 0, purchasing: 0, detailing: 0, sales: 0 },
  people: { people: [] },
  multi_role: { people: [] },
  quote_approver: { role: 'pm' },
  po_approval: { role: 'admin', limit: 10000 },
  detailing: { mode: 'in_house' },
  customer_types: { types: [] },
  policies: { quotation_validity_days: 30, upload_limit_mb: 50 },
  restricted: { takes_restricted: false, allowed_roles: [] },
  custom_fields: { fields: [] },
};

type Props<K extends QuestionKey> = {
  value: AnswerMap[K];
  onChange: (v: AnswerMap[K]) => void;
  /** Field errors keyed by path inside the answer, e.g. "email_domain" or "people.0.email". */
  errors: Record<string, string>;
  /** Other answers some questions need (people names for multi_role). */
  context: { peopleNames: string[] };
};

function Err({ msg }: { msg?: string }) {
  return msg ? <span className="error-text">{msg}</span> : null;
}

function Toggle<T extends string>({ options, value, onChange, label }: { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className="chip" role="radio" aria-checked={value === v} aria-pressed={value === v} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function MultiChips({ options, value, onChange, label }: { options: [string, string][]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(([v, l]) => {
        const on = value.includes(v);
        return (
          <button key={v} type="button" className="chip" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

const num = (s: string) => (s === '' ? 0 : Number(s));
const parseCsv = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

/** Comma-separated list input: keeps the typed text, reports the parsed list. */
function CsvInput({ value, onChange, label }: { value: string[]; onChange: (v: string[]) => void; label: string }) {
  const [text, setText] = useState(value.join(', '));
  const shown = JSON.stringify(parseCsv(text)) === JSON.stringify(value) ? text : value.join(', ');
  return (
    <input
      className="input"
      aria-label={label}
      value={shown}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseCsv(e.target.value));
      }}
    />
  );
}

export const QUESTION_FIELDS: { [K in QuestionKey]: (p: Props<K>) => ReactNode } = {
  company: ({ value, onChange, errors }) => (
    <div className="fields">
      <label className="field">
        <span>Company name</span>
        <input className="input" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} aria-invalid={!!errors.name} />
        <Err msg={errors.name} />
      </label>
      <label className="field">
        <span>Email domain</span>
        <input
          className="input"
          placeholder="usstair.com"
          value={value.email_domain}
          onChange={(e) => onChange({ ...value, email_domain: e.target.value })}
          aria-invalid={!!errors.email_domain}
        />
        <Err msg={errors.email_domain} />
      </label>
    </div>
  ),

  sign_in: ({ value, onChange }) => (
    <>
      <Toggle
        label="Sign-in provider"
        value={value.provider}
        onChange={(provider) => onChange({ ...value, provider })}
        options={[
          ['microsoft', 'Microsoft 365'],
          ['google', 'Google Workspace'],
          ['none', 'Neither'],
        ]}
      />
      <label className="check" style={{ marginTop: 12 }}>
        <input
          type="checkbox"
          checked={value.email_link || value.provider === 'none'}
          disabled={value.provider === 'none'}
          onChange={(e) => onChange({ ...value, email_link: e.target.checked })}
        />
        Also allow emailed sign-in links
      </label>
    </>
  ),

  trades: ({ value, onChange }) => (
    <>
      <MultiChips label="Trades" options={Object.entries(TRADE_LABELS)} value={value.keys} onChange={(keys) => onChange({ ...value, keys })} />
      <label className="field" style={{ marginTop: 12 }}>
        <span>Other trades (comma separated)</span>
        <CsvInput label="Other trades" value={value.other} onChange={(other) => onChange({ ...value, other })} />
      </label>
    </>
  ),

  team_size: ({ value, onChange, errors }) => (
    <div className="fields">
      {JOBS.map((j) => (
        <label key={j} className="field">
          <span>{JOB_LABELS[j]}</span>
          <input
            className="input"
            type="number"
            min={0}
            max={500}
            value={value[j]}
            onChange={(e) => onChange({ ...value, [j]: Math.max(0, num(e.target.value)) })}
          />
          <Err msg={errors[j]} />
        </label>
      ))}
    </div>
  ),

  people: ({ value, onChange, errors }) => {
    const set = (i: number, patch: Partial<AnswerMap['people']['people'][number]>) =>
      onChange({ people: value.people.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
    return (
      <>
        {value.people.map((p, i) => (
          <div key={i} className="fields person-row">
            <label className="field">
              <span>Name</span>
              <input className="input" value={p.name} onChange={(e) => set(i, { name: e.target.value })} />
              <Err msg={errors[`people.${i}.name`]} />
            </label>
            <label className="field">
              <span>Work email</span>
              <input className="input" type="email" value={p.email ?? ''} onChange={(e) => set(i, { email: e.target.value || null })} />
              <Err msg={errors[`people.${i}.email`]} />
            </label>
            <label className="field">
              <span>Main job</span>
              <select className="select" value={p.job} onChange={(e) => set(i, { job: e.target.value as Job })}>
                {JOBS.map((j) => (
                  <option key={j} value={j}>
                    {JOB_LABELS[j]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn ghost"
              aria-label={`Remove ${p.name || 'person'}`}
              onClick={() => onChange({ people: value.people.filter((_, j) => j !== i) })}
            >
              Remove
            </button>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => onChange({ people: [...value.people, { name: '', email: null, job: 'estimating' }] })}>
          + Add a person
        </button>
      </>
    );
  },

  multi_role: ({ value, onChange, errors, context }) => {
    const set = (i: number, patch: Partial<AnswerMap['multi_role']['people'][number]>) =>
      onChange({ people: value.people.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
    return (
      <>
        <datalist id="people-names">
          {context.peopleNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {value.people.map((p, i) => (
          <div key={i} className="fields person-row">
            <label className="field">
              <span>Who</span>
              <input className="input" list="people-names" value={p.name} onChange={(e) => set(i, { name: e.target.value })} />
              <Err msg={errors[`people.${i}.name`]} />
            </label>
            <div className="field" style={{ gridColumn: 'span 2' }}>
              <span>Jobs</span>
              <MultiChips
                label={`Jobs for ${p.name || 'person'}`}
                options={STAFF_ROLES.filter((r) => r !== 'admin').map((r) => [r, ROLE_LABELS[r] ?? r])}
                value={p.roles}
                onChange={(roles) => set(i, { roles: roles as StaffRole[] })}
              />
              <Err msg={errors[`people.${i}.roles`]} />
            </div>
            <button type="button" className="btn ghost" onClick={() => onChange({ people: value.people.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => onChange({ people: [...value.people, { name: '', roles: [] }] })}>
          + Someone does more than one job
        </button>
      </>
    );
  },

  quote_approver: ({ value, onChange }) => (
    <Toggle
      label="Quotation approver"
      value={value.role}
      onChange={(role) => onChange({ role })}
      options={[
        ['pm', 'Project managers'],
        ['sales', 'Sales'],
        ['estimator', 'Estimators'],
        ['admin', 'Only admins'],
      ]}
    />
  ),

  po_approval: ({ value, onChange, errors }) => (
    <>
      <Toggle
        label="PO approver"
        value={value.role}
        onChange={(role) => onChange({ ...value, role })}
        options={[
          ['admin', 'Admins'],
          ['pm', 'Project managers'],
          ['purchasing', 'Purchasing'],
        ]}
      />
      <label className="field" style={{ marginTop: 12, maxWidth: 260 }}>
        <span>Needs approval above ($)</span>
        <input className="input" type="number" min={0} step={500} value={value.limit} onChange={(e) => onChange({ ...value, limit: num(e.target.value) })} />
        <Err msg={errors.limit} />
      </label>
    </>
  ),

  business: ({ value, onChange, errors }) => (
    <>
      <Toggle
        label="What your company does"
        value={value.kind}
        onChange={(kind) => onChange({ ...value, kind })}
        options={[
          ['fabricator', 'Fabricator / manufacturer'],
          ['installer', 'Installer / erector'],
          ['fabricate_install', 'Fabricate and install'],
          ['distributor', 'Distributor / supplier'],
        ]}
      />
      <p className="muted" style={{ margin: '14px 0 6px' }}>
        Who manufactures what you sell?
      </p>
      <Toggle
        label="Who manufactures"
        value={value.manufacturing}
        onChange={(manufacturing) => onChange({ ...value, manufacturing, manufacturer_name: manufacturing === 'in_house' ? null : value.manufacturer_name })}
        options={[
          ['in_house', 'We do, in our own shop'],
          ['outside', 'An outside shop'],
        ]}
      />
      {value.manufacturing === 'outside' && (
        <label className="field" style={{ marginTop: 12, maxWidth: 360 }}>
          <span>Manufacturer’s name</span>
          <input className="input" value={value.manufacturer_name ?? ''} onChange={(e) => onChange({ ...value, manufacturer_name: e.target.value || null })} />
          <Err msg={errors.manufacturer_name} />
        </label>
      )}
    </>
  ),

  portals: ({ value, onChange }) => (
    <div className="fields" role="group" aria-label="Portals">
      <label className="check">
        <input type="checkbox" checked disabled /> Staff app (always on) — your team’s projects, estimates and quotations
      </label>
      <label className="check">
        <input type="checkbox" checked={value.customer} onChange={(e) => onChange({ ...value, customer: e.target.checked })} /> Customer portal — customers sign up, send plans and see your quotations
      </label>
      <label className="check">
        <input type="checkbox" checked={false} disabled /> Supplier portal — coming later (suppliers will quote through bids)
      </label>
    </div>
  ),

  detailing: ({ value, onChange }) => (
    <Toggle
      label="Detailing"
      value={value.mode}
      onChange={(mode) => onChange({ mode })}
      options={[
        ['in_house', 'In-house'],
        ['outside', 'Outside firm'],
      ]}
    />
  ),

  customer_types: ({ value, onChange, errors }) => (
    <>
      <MultiChips label="Customer types" options={Object.entries(CUSTOMER_TYPE_LABELS)} value={value.types} onChange={(types) => onChange({ types })} />
      <Err msg={errors.types} />
    </>
  ),

  policies: ({ value, onChange, errors }) => (
    <div className="fields">
      <label className="field">
        <span>Quotations are valid for (days)</span>
        <input
          className="input"
          type="number"
          min={1}
          max={365}
          value={value.quotation_validity_days}
          onChange={(e) => onChange({ ...value, quotation_validity_days: num(e.target.value) })}
        />
        <Err msg={errors.quotation_validity_days} />
      </label>
      <label className="field">
        <span>Largest upload (MB)</span>
        <input
          className="input"
          type="number"
          min={1}
          max={2000}
          value={value.upload_limit_mb}
          onChange={(e) => onChange({ ...value, upload_limit_mb: num(e.target.value) })}
        />
        <Err msg={errors.upload_limit_mb} />
      </label>
    </div>
  ),

  restricted: ({ value, onChange }) => (
    <>
      <Toggle
        label="Restricted projects"
        value={value.takes_restricted ? 'yes' : 'no'}
        onChange={(v) => onChange({ ...value, takes_restricted: v === 'yes' })}
        options={[
          ['no', 'No'],
          ['yes', 'Yes'],
        ]}
      />
      {value.takes_restricted && (
        <div className="field" style={{ marginTop: 12 }}>
          <span>Who may open their files? (admins always can)</span>
          <MultiChips
            label="Roles allowed on restricted projects"
            options={STAFF_ROLES.filter((r) => r !== 'admin').map((r) => [r, ROLE_LABELS[r] ?? r])}
            value={value.allowed_roles}
            onChange={(roles) => onChange({ ...value, allowed_roles: roles as StaffRole[] })}
          />
        </div>
      )}
    </>
  ),

  custom_fields: ({ value, onChange, errors }) => {
    const set = (i: number, patch: Partial<AnswerMap['custom_fields']['fields'][number]>) =>
      onChange({ fields: value.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
    return (
      <>
        {value.fields.map((f, i) => (
          <div key={i} className="fields person-row">
            <label className="field">
              <span>Field name</span>
              <input className="input" value={f.label} onChange={(e) => set(i, { label: e.target.value })} />
              <Err msg={errors[`fields.${i}.label`]} />
            </label>
            <label className="field">
              <span>Type</span>
              <select className="select" value={f.type} onChange={(e) => set(i, { type: e.target.value as FieldType })}>
                {Object.entries(FIELD_TYPE_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            {f.type === 'select' && (
              <label className="field">
                <span>Choices (comma separated)</span>
                <CsvInput label="Choices" value={f.options ?? []} onChange={(options) => set(i, { options })} />
                <Err msg={errors[`fields.${i}.options`]} />
              </label>
            )}
            <label className="check">
              <input type="checkbox" checked={f.required} onChange={(e) => set(i, { required: e.target.checked })} />
              Required
            </label>
            <button type="button" className="btn ghost" onClick={() => onChange({ fields: value.fields.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => onChange({ fields: [...value.fields, { label: '', type: 'text', required: false }] })}>
          + Add a field
        </button>
      </>
    );
  },
};
