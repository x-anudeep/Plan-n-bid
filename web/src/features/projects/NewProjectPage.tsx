import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { isApiError } from '../../app/api/errors';
import { projectsApi, type Customer, type CustomFieldDef, type Estimator, type Project, type ProjectOptions } from './api';
import { AssignSelect, ErrorBanner, PageHeader, errorMessage, formatDue, useDebounced } from './ui';

/** Until GET /projects/options answers (or if it fails). */
const FALLBACK_OPTIONS: ProjectOptions = {
  trades: [
    { key: 'stairs', label: 'Stairs' },
    { key: 'railings', label: 'Railings' },
    { key: 'windows', label: 'Windows' },
    { key: 'ladders', label: 'Ladders' },
    { key: 'misc_metals', label: 'Misc metals' },
  ],
  price_scope_options: {},
  custom_fields: [],
  customer_personas: ['gc', 'erector', 'owner', 'architect_engineer', 'other'],
  upload_limit_mb: 50,
};
const DEFAULT_SCOPE = ['Fabricate', 'Install', 'Delivery', 'Engineering', 'Galvanizing', 'Paint'];
const PERSONA_LABELS: Record<string, string> = {
  gc: 'General contractor',
  erector: 'Erector',
  owner: 'Owner',
  architect_engineer: 'Architect / engineer',
  other: 'Other',
};

/** Price-scope choices for the chosen trade (or every trade's choices if none is chosen yet). */
function scopeChoices(o: ProjectOptions, trade: string): string[] {
  if (trade && o.price_scope_options[trade]) return o.price_scope_options[trade]!;
  const all = Object.values(o.price_scope_options).flat();
  return all.length ? [...new Set(all)] : DEFAULT_SCOPE;
}

function CustomFieldInput({ def, value, onChange }: { def: CustomFieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const label = `${def.label}${def.required ? ' *' : ''}`;
  if (def.type === 'bool') {
    return (
      <label className="check">
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
    );
  }
  return (
    <label className="field">
      <span>{label}</span>
      {def.type === 'select' ? (
        <select className="select" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Choose…</option>
          {(def.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="input"
          type={def.type === 'number' ? 'number' : def.type === 'date' ? 'date' : 'text'}
          value={value == null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value === '' ? null : def.type === 'number' ? Number(e.target.value) : e.target.value)}
        />
      )}
    </label>
  );
}

type Form = {
  name: string;
  contact_name: string;
  contact_email: string;
  job_site: string;
  due_at: string; // yyyy-mm-dd
  trade: string;
  price_scope: string[];
  restricted: 'yes' | 'no' | 'not_sure';
  delegated_design: boolean;
  estimator_id: string | null;
  notify: boolean;
  message: string;
  custom: Record<string, unknown>;
};

const EMPTY: Form = {
  name: '',
  contact_name: '',
  contact_email: '',
  job_site: '',
  due_at: '',
  trade: '',
  price_scope: [],
  restricted: 'no',
  delegated_design: false,
  estimator_id: null,
  notify: true,
  message: '',
  custom: {},
};

type Result = { project: Project; uploaded: string[]; failedUploads: string[]; notifiedTo: string | null; notifyError: string | null };

/** New project: Customer, Drawings, Project, Estimator, Let the customer know → Created summary. */
export default function NewProjectPage() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [estimators, setEstimators] = useState<Estimator[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const [options, setOptions] = useState<ProjectOptions>(FALLBACK_OPTIONS);

  useEffect(() => {
    projectsApi.estimators().then(setEstimators, () => setEstimators([]));
    projectsApi.options().then(setOptions, () => setOptions(FALLBACK_OPTIONS));
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const limitBytes = options.upload_limit_mb * 1024 * 1024;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Project name is required.';
    if (form.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email)) errs.contact_email = 'Enter a valid email.';
    for (const d of options.custom_fields) {
      const v = form.custom[d.key];
      if (d.required && (v === undefined || v === null || v === '')) errs[`custom_fields.${d.key}`] = `${d.label} is required.`;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    setFormError(null);
    try {
      const project = await projectsApi.create({
        name: form.name.trim(),
        customer_company_id: customer?.id ?? null,
        contact_name: form.contact_name.trim() || null,
        contact_email: form.contact_email.trim() || null,
        job_site: form.job_site.trim() || null,
        due_at: form.due_at ? new Date(`${form.due_at}T17:00:00`).toISOString() : null,
        trade: form.trade || null,
        price_scope: form.price_scope,
        restricted: form.restricted,
        delegated_design: form.delegated_design,
        estimator_id: form.estimator_id,
        custom_fields: Object.fromEntries(
          options.custom_fields
            .filter((d) => form.custom[d.key] !== undefined)
            .map((d) => [d.key, form.custom[d.key]]),
        ),
      });
      const uploaded: string[] = [];
      const failedUploads: string[] = [];
      for (const f of files) {
        if (f.size > limitBytes) {
          failedUploads.push(`${f.name} (over the ${options.upload_limit_mb} MB limit)`);
          continue;
        }
        try {
          await projectsApi.uploadFile(project.id, f);
          uploaded.push(f.name);
        } catch (err) {
          failedUploads.push(`${f.name} (${errorMessage(err)})`);
        }
      }
      let notifiedTo: string | null = null;
      let notifyError: string | null = null;
      if (form.notify && project.contact_email) {
        try {
          notifiedTo = (await projectsApi.notifyCustomer(project.id, form.message.trim() || undefined)).to;
        } catch (err) {
          notifyError = errorMessage(err);
        }
      }
      setResult({ project, uploaded, failedUploads, notifiedTo, notifyError });
      window.scrollTo?.(0, 0);
    } catch (err) {
      if (isApiError(err) && err.field) setErrors({ [err.field]: err.message });
      else setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <Created
        result={result}
        customer={customer}
        onAnother={() => {
          setResult(null);
          setForm(EMPTY);
          setCustomer(null);
          setFiles([]);
        }}
      />
    );
  }

  return (
    <>
      <PageHeader title="New project" sub="Add a project that came in by phone, email or walk-in." />
      {formError && <ErrorBanner error={formError} />}
      <form className="form-grid" onSubmit={(e) => void submit(e)} noValidate>
        <section className="form-section disabled" aria-labelledby="s0">
          <h2 id="s0">
            Paste an email <span className="tag">Coming later</span>
          </h2>
          <p className="muted" style={{ margin: 0 }}>
            Paste a customer email and we&apos;ll fill in the fields for you. Not available yet.
          </p>
          <textarea className="input" disabled rows={2} style={{ width: '100%', marginTop: 10 }} aria-label="Paste an email (coming later)" />
        </section>

        <section className="form-section" aria-labelledby="s1">
          <h2 id="s1">
            <span className="step">1</span> Customer
          </h2>
          <CustomerPicker value={customer} onChange={setCustomer} personas={options.customer_personas} />
          <div className="fields" style={{ marginTop: 12 }}>
            <label className="field">
              <span>Contact name</span>
              <input className="input" value={form.contact_name} onChange={(e) => set('contact_name', e.target.value)} />
            </label>
            <label className="field">
              <span>Contact email</span>
              <input
                className="input"
                type="email"
                value={form.contact_email}
                onChange={(e) => set('contact_email', e.target.value)}
                aria-invalid={!!errors.contact_email}
              />
              {errors.contact_email && <span className="error-text">{errors.contact_email}</span>}
            </label>
          </div>
        </section>

        <section className="form-section" aria-labelledby="s2">
          <h2 id="s2">
            <span className="step">2</span> Drawings
          </h2>
          <input
            type="file"
            multiple
            aria-label="Drawings"
            accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.tif,.tiff,.zip"
            onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? [])])}
          />
          {files.length > 0 && (
            <ul className="rows" style={{ marginTop: 10 }}>
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  <span className="grow">{f.name}</span>
                  <span className="num">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                  <button type="button" className="btn ghost" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>
            Files upload right after the project is created.
          </p>
        </section>

        <section className="form-section" aria-labelledby="s3">
          <h2 id="s3">
            <span className="step">3</span> Project
          </h2>
          <div className="fields">
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>Project name *</span>
              <input
                className="input"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                aria-invalid={!!errors.name}
                required
              />
              {errors.name && <span className="error-text">{errors.name}</span>}
            </label>
            <label className="field">
              <span>Job site</span>
              <input className="input" value={form.job_site} onChange={(e) => set('job_site', e.target.value)} placeholder="City, ST" />
            </label>
            <label className="field">
              <span>Bid due</span>
              <input className="input" type="date" value={form.due_at} onChange={(e) => set('due_at', e.target.value)} />
            </label>
            <label className="field">
              <span>Trade</span>
              <select className="select" value={form.trade} onChange={(e) => set('trade', e.target.value)}>
                <option value="">Choose…</option>
                {options.trades.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Restricted or government project?</span>
              <select className="select" value={form.restricted} onChange={(e) => set('restricted', e.target.value as Form['restricted'])}>
                <option value="no">No</option>
                <option value="yes">Yes</option>
                <option value="not_sure">Not sure</option>
              </select>
            </label>
          </div>
          <div className="field" style={{ marginTop: 12 }}>
            <span>Price scope</span>
            <div className="chips">
              {scopeChoices(options, form.trade).map((s) => {
                const on = form.price_scope.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    className="chip"
                    aria-pressed={on}
                    onClick={() => set('price_scope', on ? form.price_scope.filter((x) => x !== s) : [...form.price_scope, s])}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="check" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={form.delegated_design} onChange={(e) => set('delegated_design', e.target.checked)} />
            Delegated design (we engineer it)
          </label>
          {options.custom_fields.length > 0 && (
            <div className="fields" style={{ marginTop: 12 }} aria-label="Your fields">
              {options.custom_fields.map((d) => (
                <div key={d.key}>
                  <CustomFieldInput def={d} value={form.custom[d.key]} onChange={(v) => set('custom', { ...form.custom, [d.key]: v })} />
                  {errors[`custom_fields.${d.key}`] && <span className="error-text">{errors[`custom_fields.${d.key}`]}</span>}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="form-section" aria-labelledby="s4">
          <h2 id="s4">
            <span className="step">4</span> Estimator
          </h2>
          <label className="field" htmlFor="estimator">
            <span>Assign to (optional)</span>
          </label>
          <AssignSelect
            id="estimator"
            estimators={estimators}
            value={form.estimator_id}
            allowUnassign
            label="Leave unassigned"
            onChange={(id) => set('estimator_id', id)}
          />
          {errors.estimator_id && <p className="error-text">{errors.estimator_id}</p>}
        </section>

        <section className="form-section" aria-labelledby="s5">
          <h2 id="s5">
            <span className="step">5</span> Let the customer know
          </h2>
          <label className="check">
            <input type="checkbox" checked={form.notify} onChange={(e) => set('notify', e.target.checked)} disabled={!form.contact_email} />
            Email the contact that we received the project
          </label>
          {!form.contact_email && (
            <p className="muted" style={{ fontSize: 13 }}>
              Add a contact email above to send this.
            </p>
          )}
          {form.notify && form.contact_email && (
            <label className="field" style={{ marginTop: 10 }}>
              <span>Add a note (optional)</span>
              <textarea className="input" rows={3} value={form.message} onChange={(e) => set('message', e.target.value)} />
            </label>
          )}
        </section>

        <div className="form-actions">
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create project'}
          </button>
          <Link to="/projects" className="btn ghost">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}

function CustomerPicker({
  value,
  onChange,
  personas,
}: {
  value: Customer | null;
  onChange: (c: Customer | null) => void;
  personas: string[];
}) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const [results, setResults] = useState<Customer[]>([]);
  const [adding, setAdding] = useState(false);
  const [domain, setDomain] = useState('');
  const [persona, setPersona] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (value) return;
    let live = true;
    projectsApi.customers(dq).then(
      (r) => live && setResults(r.items),
      () => live && setResults([]),
    );
    return () => {
      live = false;
    };
  }, [dq, value]);

  async function add() {
    setError(null);
    try {
      const c = await projectsApi.createCustomer({ name: q.trim(), email_domain: domain.trim() || null, persona: persona || null });
      onChange(c);
      setAdding(false);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (value) {
    return (
      <div className="check">
        <strong>{value.name}</strong>
        {value.email_domain && <span className="muted">{value.email_domain}</span>}
        <button type="button" className="btn ghost" onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );
  }

  return (
    <div>
      <input
        className="input"
        style={{ width: '100%' }}
        placeholder="Search customers"
        aria-label="Customer"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ul className="suggest">
        {results.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onChange(c)}>
              <span>{c.name}</span>
              <span className="muted">{c.project_count} projects</span>
            </button>
          </li>
        ))}
        {q.trim() && !results.some((c) => c.name.toLowerCase() === q.trim().toLowerCase()) && (
          <li>
            <button type="button" onClick={() => setAdding(true)}>
              <span>+ Add “{q.trim()}” as a new customer</span>
            </button>
          </li>
        )}
      </ul>
      {adding && (
        <div className="fields" style={{ marginTop: 10, alignItems: 'end' }}>
          <label className="field">
            <span>Email domain (optional)</span>
            <input className="input" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="buildco.com" />
          </label>
          {personas.length > 0 && (
            <label className="field">
              <span>Customer type (optional)</span>
              <select className="select" value={persona} onChange={(e) => setPersona(e.target.value)}>
                <option value="">Choose…</option>
                {personas.map((p) => (
                  <option key={p} value={p}>
                    {PERSONA_LABELS[p] ?? p}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => void add()}>
              Add customer
            </button>
            <button type="button" className="btn ghost" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
          {error && <p className="error-text">{error}</p>}
        </div>
      )}
    </div>
  );
}

function Created({ result, customer, onAnother }: { result: Result; customer: Customer | null; onAnother: () => void }) {
  const p = result.project;
  return (
    <>
      <PageHeader title={`Created ${p.number}`} sub={p.name} />
      <section className="form-section summary" style={{ maxWidth: 820 }} aria-label="Created summary">
        <dl>
          <dt>Number</dt>
          <dd className="num">{p.number}</dd>
          <dt>Customer</dt>
          <dd>{customer?.name ?? p.customer?.name ?? '—'}</dd>
          <dt>Due</dt>
          <dd>{formatDue(p.due_at)}</dd>
          <dt>Estimator</dt>
          <dd>{p.estimator?.name ?? 'Unassigned — assign it from Home'}</dd>
          <dt>Drawings</dt>
          <dd>
            {result.uploaded.length ? `${result.uploaded.length} uploaded` : 'None'}
            {result.failedUploads.length > 0 && <div className="error-text">Not uploaded: {result.failedUploads.join(', ')}</div>}
          </dd>
          <dt>Customer told</dt>
          <dd>
            {result.notifiedTo ? `Yes, emailed ${result.notifiedTo}` : 'No'}
            {result.notifyError && <div className="error-text">{result.notifyError}</div>}
          </dd>
        </dl>
      </section>
      <div className="form-actions" style={{ marginTop: 18 }}>
        <Link to="/projects" className="btn primary">
          Go to all projects
        </Link>
        <button type="button" className="btn" onClick={onAnother}>
          Create another
        </button>
      </div>
    </>
  );
}
