import { useId, useState } from 'react';
import { PROJECT_TYPES, RESTRICTED_LABELS, SCOPE_OPTIONS, type Project, type ProjectType, type Restricted } from '../../lib/api';
import { TYPE_LABELS } from '../../app/ui';

/** The editable part of a request (handoff UploadPlan + ReviewAndSend). */
export type ProjectForm = {
  title: string;
  type: ProjectType | '';
  address: string;
  description: string;
  due_date: string;
  scope: string[];
  restricted: Restricted;
};

export const emptyForm: ProjectForm = { title: '', type: '', address: '', description: '', due_date: '', scope: [], restricted: 'no' };

export function formFromProject(p: Project): ProjectForm {
  const legacy = typeof p.data?.needed_by === 'string' ? p.data.needed_by : '';
  return {
    title: p.title,
    type: p.type,
    address: p.address ?? '',
    description: p.description ?? '',
    due_date: p.due_date ?? legacy,
    scope: p.scope ?? [],
    restricted: p.restricted ?? 'no',
  };
}

export function formProblems(f: ProjectForm) {
  return {
    title: !f.title.trim() ? 'Give the project a name.' : f.title.trim().length > 200 ? 'Keep the name under 200 characters.' : null,
    type: !f.type ? 'Pick what you need.' : null,
  };
}

/** Fields for createProject / updateDraftProject. */
export function formToInput(f: ProjectForm, data: Record<string, unknown> = {}) {
  const { needed_by: _old, ...rest } = data;
  return {
    title: f.title.trim(),
    type: f.type as ProjectType,
    address: f.address.trim() || undefined,
    description: f.description.trim() || undefined,
    due_date: f.due_date || null,
    scope: f.scope,
    restricted: f.restricted,
    data: rest,
  };
}

/** Fields for updateRequest (a sent request). */
export function formToRequest(f: ProjectForm) {
  return {
    title: f.title.trim(),
    due_date: f.due_date || null,
    address: f.address.trim() || null,
    description: f.description.trim() || null,
    scope: f.scope,
    restricted: f.restricted,
  };
}

type Props = { value: ProjectForm; onChange: (f: ProjectForm) => void; showErrors: boolean; disabled?: boolean; typeLocked?: boolean };

/** Step 1: name, what kind of work, when, where. */
export function ProjectBasics({ value: f, onChange, showErrors, disabled, typeLocked }: Props) {
  const id = useId();
  const problems = formProblems(f);
  const set = (patch: Partial<ProjectForm>) => onChange({ ...f, ...patch });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="fields">
        <label className="field">
          <span>Project name</span>
          <input className="input" value={f.title} disabled={disabled} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Ridgeline Medical Office" aria-invalid={showErrors && !!problems.title} />
          {showErrors && problems.title && <span className="error-text small">{problems.title}</span>}
        </label>
        <label className="field">
          <span>Quotation needed by (optional)</span>
          <input className="input" type="date" value={f.due_date} disabled={disabled} onChange={(e) => set({ due_date: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span>Job site (optional)</span>
        <input className="input" value={f.address} disabled={disabled} onChange={(e) => set({ address: e.target.value })} placeholder="Street, city" autoComplete="street-address" />
      </label>
      {!typeLocked && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small muted" style={{ marginBottom: 6 }} id={`${id}-type`}>
            What kind of work?
          </legend>
          <div className="chips" role="group" aria-labelledby={`${id}-type`}>
            {PROJECT_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className="chip"
                aria-pressed={f.type === t}
                disabled={disabled}
                // A new type has its own scope list: keep only the custom items.
                onClick={() => set({ type: t, scope: f.type === t ? f.scope : f.scope.filter((s) => !Object.values(SCOPE_OPTIONS).flat().includes(s)) })}
              >
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>
          {showErrors && problems.type && <span className="error-text small">{problems.type}</span>}
        </fieldset>
      )}
    </div>
  );
}

/** Step 2: what to price, restricted project, notes. */
export function RequestDetails({ value: f, onChange, disabled }: Omit<Props, 'showErrors' | 'typeLocked'>) {
  const id = useId();
  const [other, setOther] = useState('');
  const set = (patch: Partial<ProjectForm>) => onChange({ ...f, ...patch });
  const options = f.type ? SCOPE_OPTIONS[f.type] : [];
  const custom = f.scope.filter((s) => !options.includes(s));
  const toggle = (s: string) => set({ scope: f.scope.includes(s) ? f.scope.filter((x) => x !== s) : [...f.scope, s] });
  const addOther = () => {
    const v = other.trim();
    if (v && !f.scope.includes(v)) set({ scope: [...f.scope, v] });
    setOther('');
  };
  return (
    <div className="stack" style={{ gap: 18 }}>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field-legend">What should vendors price?</legend>
        <div className="opts" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          {[...options, ...custom].map((s) => (
            <label key={s} className="opt">
              <input type="checkbox" checked={f.scope.includes(s)} disabled={disabled} onChange={() => toggle(s)} /> {s}
            </label>
          ))}
        </div>
        <div className="row-actions" style={{ marginTop: 8 }}>
          <input
            className="input"
            style={{ maxWidth: 280 }}
            value={other}
            maxLength={60}
            disabled={disabled}
            aria-label="Something else to price"
            placeholder="Something else…"
            onChange={(e) => setOther(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addOther();
              }
            }}
          />
          <button type="button" className="btn" disabled={disabled || !other.trim()} onClick={addOther}>
            Add
          </button>
        </div>
      </fieldset>
      <fieldset className="note" style={{ margin: 0 }}>
        <legend className="field-legend" id={`${id}-gov`} style={{ float: 'left', padding: 0 }}>
          Is this a government or restricted project?
        </legend>
        <div className="opts" style={{ clear: 'both', display: 'flex', flexWrap: 'wrap' }} role="radiogroup" aria-labelledby={`${id}-gov`}>
          {(Object.keys(RESTRICTED_LABELS) as Restricted[]).map((r) => (
            <label key={r} className="opt">
              <input type="radio" name={`${id}-gov`} checked={f.restricted === r} disabled={disabled} onChange={() => set({ restricted: r })} /> {RESTRICTED_LABELS[r]}
            </label>
          ))}
        </div>
        <p className="small muted" style={{ margin: '8px 0 0' }}>
          If yes or not sure, vendors are told to keep your files to their own staff.
        </p>
      </fieldset>
      <label className="field">
        <span>Anything vendors should know? (optional)</span>
        <textarea className="input" value={f.description} disabled={disabled} onChange={(e) => set({ description: e.target.value })} placeholder="Sizes, finishes, timeline, access…" />
      </label>
    </div>
  );
}

/** Both parts on one form (draft editing, "Edit details" on a sent request). */
export function ProjectFields(props: Props) {
  return (
    <div className="stack" style={{ gap: 18 }}>
      <ProjectBasics {...props} />
      <RequestDetails value={props.value} onChange={props.onChange} disabled={props.disabled} />
    </div>
  );
}
