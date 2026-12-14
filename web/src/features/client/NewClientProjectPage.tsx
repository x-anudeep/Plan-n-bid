import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createProject, submitProject, uploadDocument, type ProjectDocument } from '../../lib/api';
import { ErrorBanner, FileDrop, PageHeader, errorMessage, formatBytes } from '../../app/ui';
import { emptyForm, formProblems, formToInput, ProjectFields, type ProjectForm } from './ProjectFields';
import type { ProjectFlash } from './ClientProjectPage';

type Pending = { file: File; kind: ProjectDocument['kind'] };

/** New project: details + drawings, then save as a draft or submit (handoff PortalRequest). */
export default function NewClientProjectPage() {
  const [form, setForm] = useState<ProjectForm>(emptyForm);
  const [files, setFiles] = useState<Pending[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const problems = formProblems(form);
  const valid = !problems.title && !problems.type;

  function add(list: File[]) {
    setFiles((cur) => {
      const hasMain = cur.some((f) => f.kind === 'required');
      // The first file is the main plan set unless one is already marked.
      return [...cur, ...list.map((file, i) => ({ file, kind: (!hasMain && i === 0 ? 'required' : 'optional') as Pending['kind'] }))];
    });
  }

  async function save(submit: boolean) {
    setTried(true);
    if (!valid || busy) return;
    if (submit && !files.length) {
      setError('Add at least one plan file before submitting, or save as a draft.');
      return;
    }
    setError(null);
    setBusy('Creating the project…');
    let projectId: string | null = null;
    const flash: ProjectFlash = {};
    try {
      const p = await createProject(formToInput(form));
      projectId = p.id;
      const failed: string[] = [];
      for (const [i, f] of files.entries()) {
        setBusy(`Uploading ${i + 1} of ${files.length}: ${f.file.name}…`);
        try {
          await uploadDocument(p.id, f.file, f.kind);
        } catch (e) {
          failed.push(`${f.file.name} (${errorMessage(e)})`);
        }
      }
      if (failed.length) flash.error = `These files didn't upload: ${failed.join('; ')}. Add them again below.`;
      if (submit && failed.length < files.length) {
        setBusy('Submitting…');
        try {
          await submitProject(p.id);
          flash.ok = 'Submitted. Approved vendors have been emailed, and their proposals will show up here.';
        } catch (e) {
          flash.error = [flash.error, `Saved as a draft, but not submitted: ${errorMessage(e)}`].filter(Boolean).join(' ');
        }
      } else if (!submit) {
        flash.ok = 'Saved as a draft. Submit it when you’re ready.';
      }
      navigate(`/client/projects/${p.id}`, { state: flash });
    } catch (e) {
      setBusy(null);
      if (projectId) navigate(`/client/projects/${projectId}`, { state: { error: errorMessage(e) } satisfies ProjectFlash });
      else setError(errorMessage(e));
    }
  }

  return (
    <div className="stack">
      <Link to="/client/projects" className="back-link">
        ← My projects
      </Link>
      <PageHeader title="Send us your plans." kicker="New project" sub="Approved window, stairs and glass vendors review it and send you proposals." />
      {error && <ErrorBanner error={error} />}
      <div className="two-col">
        <div className="form-grid" style={{ maxWidth: 'none' }}>
          <section className="form-section">
            <h2>
              <span className="step">01</span> Drawings
            </h2>
            <FileDrop onFiles={add} disabled={!!busy} />
            {files.length > 0 && (
              <ul className="docs" style={{ marginTop: 12 }} aria-label="Files to upload">
                {files.map((f, i) => (
                  <li key={`${f.file.name}-${i}`}>
                    <span className="grow">
                      <span className="name">{f.file.name}</span>
                      <span className="small muted" style={{ display: 'block' }}>
                        {formatBytes(f.file.size)}
                      </span>
                    </span>
                    <label className="check small">
                      <input
                        type="checkbox"
                        checked={f.kind === 'required'}
                        disabled={!!busy}
                        onChange={(e) => setFiles((cur) => cur.map((x, j) => (j === i ? { ...x, kind: e.target.checked ? 'required' : 'optional' } : x)))}
                      />
                      Main plans
                    </label>
                    <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} aria-label={`Remove ${f.file.name}`}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="small muted" style={{ margin: '10px 0 0' }}>
              Mark the drawing set as <b>Main plans</b>; specs and photos can be supporting files.
            </p>
          </section>
          <section className="form-section">
            <h2>
              <span className="step">02</span> Project
            </h2>
            <ProjectFields value={form} onChange={setForm} showErrors={tried} disabled={!!busy} />
          </section>
          <div className="form-actions">
            <button type="button" className="btn primary" disabled={!!busy} onClick={() => void save(true)}>
              Upload and submit
            </button>
            <button type="button" className="btn" disabled={!!busy} onClick={() => void save(false)}>
              Save as draft
            </button>
            {busy && (
              <span className="muted small" role="status">
                {busy}
              </span>
            )}
          </div>
        </div>
        <aside className="card">
          <h2 className="disp" style={{ fontSize: 20, marginTop: 0 }}>
            What happens next
          </h2>
          <ol className="timeline" style={{ marginTop: 12 }}>
            {[
              'Approved vendors get an email and review your plans.',
              'They send you proposals. Each new version replaces the last.',
              'You accept one, ask for a revision, or decline.',
            ].map((t, i) => (
              <li key={t}>
                <span className="mark">{i + 1}</span>
                <span>{t}</span>
                <span />
              </li>
            ))}
          </ol>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Your contact details are shared only with vendors reviewing your project. Suppliers never see them.
          </p>
        </aside>
      </div>
    </div>
  );
}
