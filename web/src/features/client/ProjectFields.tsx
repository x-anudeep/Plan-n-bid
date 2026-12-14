import { useId } from 'react';
import { PROJECT_TYPES, type Project, type ProjectType } from '../../lib/api';
import { TYPE_LABELS } from '../../app/ui';

/** The editable part of a project (handoff PortalRequest "Project"). `needed_by` lives in `project.data`. */
export type ProjectForm = { title: string; type: ProjectType | ''; address: string; description: string; needed_by: string };

export const emptyForm: ProjectForm = { title: '', type: '', address: '', description: '', needed_by: '' };

export function formFromProject(p: Project): ProjectForm {
  return {
    title: p.title,
    type: p.type,
    address: p.address ?? '',
    description: p.description ?? '',
    needed_by: typeof p.data?.needed_by === 'string' ? p.data.needed_by : '',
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
  return {
    title: f.title.trim(),
    type: f.type as ProjectType,
    address: f.address.trim() || undefined,
    description: f.description.trim() || undefined,
    data: { ...data, needed_by: f.needed_by || null },
  };
}

type Props = { value: ProjectForm; onChange: (f: ProjectForm) => void; showErrors: boolean; disabled?: boolean };

export function ProjectFields({ value: f, onChange, showErrors, disabled }: Props) {
  const id = useId();
  const problems = formProblems(f);
  const set = (patch: Partial<ProjectForm>) => onChange({ ...f, ...patch });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <label className="field">
        <span>Project name</span>
        <input className="input" value={f.title} disabled={disabled} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Kitchen windows, 12 Elm St" aria-invalid={showErrors && !!problems.title} />
        {showErrors && problems.title && <span className="error-text small">{problems.title}</span>}
      </label>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small muted" style={{ marginBottom: 6 }} id={`${id}-type`}>
          What should vendors price?
        </legend>
        <div className="chips" role="group" aria-labelledby={`${id}-type`}>
          {PROJECT_TYPES.map((t) => (
            <button key={t} type="button" className="chip" aria-pressed={f.type === t} disabled={disabled} onClick={() => set({ type: t })}>
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>
        {showErrors && problems.type && <span className="error-text small">{problems.type}</span>}
      </fieldset>
      <div className="fields">
        <label className="field">
          <span>Job site address (optional)</span>
          <input className="input" value={f.address} disabled={disabled} onChange={(e) => set({ address: e.target.value })} autoComplete="street-address" />
        </label>
        <label className="field">
          <span>Proposals needed by (optional)</span>
          <input className="input" type="date" value={f.needed_by} disabled={disabled} onChange={(e) => set({ needed_by: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span>Anything vendors should know? (optional)</span>
        <textarea className="input" value={f.description} disabled={disabled} onChange={(e) => set({ description: e.target.value })} placeholder="Sizes, finishes, timeline, access…" />
      </label>
    </div>
  );
}
