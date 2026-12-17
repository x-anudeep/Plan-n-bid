import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  addTakeoffLine,
  deleteTakeoffLine,
  extractPlan,
  getProject,
  importTakeoff,
  listTakeoff,
  updateTakeoffLine,
  TAKEOFF_CATEGORIES,
  TAKEOFF_CATEGORY_LABELS,
  type ProjectDocument,
  type TakeoffCategory,
  type TakeoffLine,
  type TakeoffLineInput,
} from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { Bar, ConfirmBar, ErrorBanner, Loading, PageHeader, Pill, Sheet, Stats, TYPE_LABELS, YouDo, errorMessage, useLoad } from '../../app/ui';
import { ProjectTabs, sizeOf } from './ProjectTabs';
import './vendor.css';

const STATUS_PILL = {
  ai: ['ai', 'AI read'],
  review: ['rev', 'Needs review'],
  ok: ['ok', 'Checked'],
} as const;

type Form = { tag: string; category: TakeoffCategory; description: string; quantity: string; unit: string; width_in: string; height_in: string; location: string };
const blank: Form = { tag: '', category: 'window', description: '', quantity: '1', unit: 'ea', width_in: '', height_in: '', location: '' };
const toForm = (l: TakeoffLine): Form => ({
  tag: l.tag ?? '', category: l.category, description: l.description, quantity: String(l.quantity), unit: l.unit,
  width_in: l.width_in == null ? '' : String(l.width_in), height_in: l.height_in == null ? '' : String(l.height_in), location: l.location ?? '',
});
const size = (v: string) => (v.trim() === '' ? null : Number(v));
function fromForm(f: Form): TakeoffLineInput {
  return {
    tag: f.tag.trim() || null, category: f.category, description: f.description.trim(), quantity: Number(f.quantity) || 0,
    unit: f.unit.trim() || 'ea', width_in: size(f.width_in), height_in: size(f.height_in), location: f.location.trim() || null,
  };
}
const readError = (d: ProjectDocument) => (d.extraction_error ?? 'The plan reader stopped.').replace(/^Error:\s*/, '').slice(0, 240);
const isPlan = (d: ProjectDocument) => !d.mime_type || /pdf|image/.test(d.mime_type);

/** Vendor: what we'll price on this project (handoff Takeoff / V2Review). AI reads the plans; people check every item. */
export default function TakeoffPage() {
  const { id = '' } = useParams();
  const { can } = useSession();
  const edit = can('estimate.manage');
  const { data, error: loadError, reload } = useLoad(async () => {
    const [project, lines] = await Promise.all([getProject(id), listTakeoff(id)]);
    return { project, lines };
  }, [id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [aiOff, setAiOff] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [adding, setAdding] = useState<Form>(blank);
  const [confirm, setConfirm] = useState<{ text: string; label: string; run: () => Promise<unknown> } | null>(null);

  // While a plan is being read, look again every few seconds.
  const reading = data?.project.project_documents.some((d) => d.extraction_status === 'processing' || d.extraction_status === 'pending');
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void reload(), 5000);
    return () => clearInterval(t);
  }, [reading, reload]);

  if (!data) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the takeoff…" />;
  const { project: p, lines } = data;
  const docs = p.project_documents.filter(isPlan);
  const mine = [...p.proposals].sort((a, b) => b.version_number - a.version_number);
  const aiLeft = lines.filter((l) => l.status === 'ai').length;
  const reviewLeft = lines.filter((l) => l.status === 'review').length;
  const left = aiLeft + reviewLeft;
  const included = lines.filter((l) => l.included);

  async function run(label: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(label);
    setError(null);
    setOk(null);
    try {
      await fn();
      await reload();
      if (done) setOk(done);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function read(doc: ProjectDocument) {
    setBusy(`read-${doc.id}`);
    setError(null);
    setOk(null);
    try {
      await extractPlan(doc.id);
      await reload();
    } catch (e) {
      const msg = errorMessage(e);
      if (/switched on|isn.t available/i.test(msg)) setAiOff(msg);
      else setError(msg);
    } finally {
      setBusy(null);
    }
  }

  const fromDoc = (doc: ProjectDocument) => lines.filter((l) => l.document_id === doc.id).length;
  function addFrom(doc: ProjectDocument) {
    const already = fromDoc(doc);
    const go = () => run(`import-${doc.id}`, () => importTakeoff(doc.id, already > 0), `Added the items from ${doc.name}. Check each one against the plan.`);
    if (already) {
      setConfirm({ text: `Replace the ${already} item${already === 1 ? '' : 's'} from ${doc.name}? Your changes to them are lost (items you typed stay).`, label: 'Replace them', run: go });
    } else void go();
  }

  async function saveEdit(e: FormEvent, line: TakeoffLine) {
    e.preventDefault();
    if (!form.description.trim()) return setError('Describe the item.');
    if (await run(`save-${line.id}`, () => updateTakeoffLine(line.id, { ...fromForm(form), status: 'ok', note: line.status === 'ok' ? line.note : null }))) setEditing(null);
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!adding.description.trim()) return setError('Describe the item.');
    const position = Math.max(0, ...lines.map((l) => l.position)) + 1;
    if (await run('add', () => addTakeoffLine(id, { ...fromForm(adding), position }))) setAdding({ ...blank, category: adding.category });
  }
  const checkAll = () => run('check-all', () => Promise.all(lines.filter((l) => l.status === 'ai').map((l) => updateTakeoffLine(l.id, { status: 'ok' }))), 'Marked every AI item as checked.');

  const field = (f: Form, set: (f: Form) => void, k: keyof Form, label: string, extra: Record<string, unknown> = {}) => (
    <input className="input cell" aria-label={label} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} {...extra} />
  );
  const category = (f: Form, set: (f: Form) => void) => (
    <select className="input cell" aria-label="Category" value={f.category} onChange={(e) => set({ ...f, category: e.target.value as TakeoffCategory })}>
      {TAKEOFF_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {TAKEOFF_CATEGORY_LABELS[c]}
        </option>
      ))}
    </select>
  );

  return (
    <div className="stack">
      <Link to="/vendor/projects" className="back-link">
        ← Projects
      </Link>
      <PageHeader
        title={left ? `${left} of ${lines.length} items need you.` : lines.length ? `Takeoff: ${included.length} items go to the estimate.` : 'Takeoff'}
        kicker={
          <>
            {p.title} · {TYPE_LABELS[p.type]}
          </>
        }
      />
      <ProjectTabs projectId={p.id} quotationId={mine[0]?.id} takeoffDone={lines.length > 0 && left === 0} />
      {error && <ErrorBanner error={error} />}
      {ok && <div className="banner banner--ok">{ok}</div>}
      {confirm && (
        <ConfirmBar
          text={confirm.text}
          label={confirm.label}
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            void c.run();
          }}
        />
      )}
      <YouDo>check every item the AI read against the plan, fix what it flagged, untick what you won’t price. Then build the estimate.</YouDo>
      <Stats
        items={[
          [String(lines.length), 'items on the takeoff'],
          [String(aiLeft), 'AI items to check'],
          [String(reviewLeft), 'flagged for review'],
          [String(included.length), 'go to the estimate'],
        ]}
      />

      <section>
        <Sheet right={`${docs.length} file${docs.length === 1 ? '' : 's'}`}>Read the plans with AI</Sheet>
        {aiOff && (
          <div className="banner banner--info" role="status">
            {aiOff}
          </div>
        )}
        {docs.length ? (
          <ul className="rows" aria-label="Plans">
            {docs.map((d) => {
              const n = d.extracted_data?.items?.length ?? 0;
              const added = fromDoc(d);
              return (
                <li key={d.id}>
                  <span className="grow">
                    <span className="title">{d.name}</span>
                    <span className="meta small muted">
                      {d.extraction_status === 'done'
                        ? `Read: ${n} item${n === 1 ? '' : 's'} found${added ? ` · ${added} on your takeoff` : ''}`
                        : d.extraction_status === 'processing' || d.extraction_status === 'pending'
                          ? 'Reading… this takes a minute or two.'
                          : d.extraction_status === 'failed'
                            ? `Couldn’t read it: ${readError(d)}`
                            : 'Not read yet'}
                    </span>
                    {d.extraction_status === 'done' && !!d.extracted_data?.notes?.length && (
                      <span className="small" style={{ display: 'block', marginTop: 4 }}>
                        <b>Reader notes:</b> {d.extracted_data.notes.join(' · ')}
                      </span>
                    )}
                  </span>
                  {d.extraction_status === 'done' ? (
                    <Pill tone="ok">Read</Pill>
                  ) : d.extraction_status === 'processing' || d.extraction_status === 'pending' ? (
                    <Pill tone="ai">Reading</Pill>
                  ) : d.extraction_status === 'failed' ? (
                    <Pill tone="bad">Failed</Pill>
                  ) : null}
                  {edit && (
                    <span className="row-actions">
                      {d.extraction_status === 'done' && n > 0 && (
                        <button type="button" className={`btn${added ? '' : ' primary'}`} disabled={!!busy} onClick={() => addFrom(d)}>
                          {added ? 'Replace items' : `Add ${n} item${n === 1 ? '' : 's'} to takeoff`}
                        </button>
                      )}
                      {d.extraction_status !== 'processing' && d.extraction_status !== 'pending' && (
                        <button type="button" className="btn" disabled={!!busy} onClick={() => void read(d)}>
                          {busy === `read-${d.id}` ? 'Starting…' : d.extraction_status === 'none' ? 'Read with AI' : 'Read again'}
                        </button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted">The customer hasn’t uploaded plans yet. You can still type the items in.</p>
        )}
      </section>

      <section>
        <Sheet right={edit && aiLeft > 0 ? (
          <button type="button" className="btn ghost" disabled={!!busy} onClick={() => void checkAll()}>
            Mark {aiLeft} AI item{aiLeft === 1 ? '' : 's'} checked
          </button>
        ) : undefined}>
          Items
        </Sheet>
        <div className="table-wrap">
          <table className="data lines takeoff" aria-label="Takeoff items">
            <thead>
              <tr>
                <th scope="col" style={{ width: 40 }}>
                  <span className="vh">In estimate</span>
                </th>
                <th scope="col" style={{ width: 130 }}>
                  Status
                </th>
                <th scope="col" style={{ width: 90 }}>
                  Tag
                </th>
                <th scope="col">Item</th>
                <th scope="col" style={{ width: 120 }}>
                  Category
                </th>
                <th scope="col" className="right" style={{ width: 90 }}>
                  Qty
                </th>
                <th scope="col" style={{ width: 70 }}>
                  Unit
                </th>
                <th scope="col" style={{ width: 150 }}>
                  Size (in)
                </th>
                <th scope="col" style={{ width: 170 }}>
                  <span className="vh">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) =>
                editing === l.id ? (
                  <tr key={l.id} className="editing">
                    <td />
                    <td>
                      <Pill tone={STATUS_PILL[l.status][0]}>{STATUS_PILL[l.status][1]}</Pill>
                    </td>
                    <td>{field(form, setForm, 'tag', 'Tag')}</td>
                    <td>
                      {field(form, setForm, 'description', 'Item')}
                      {field(form, setForm, 'location', 'Where', { placeholder: 'Where (sheet, elevation, room)', style: { marginTop: 4 } })}
                    </td>
                    <td>{category(form, setForm)}</td>
                    <td>{field(form, setForm, 'quantity', 'Quantity', { type: 'number', min: 0, step: 'any', className: 'input cell right' })}</td>
                    <td>{field(form, setForm, 'unit', 'Unit')}</td>
                    <td>
                      <span className="size-inputs">
                        {field(form, setForm, 'width_in', 'Width in inches', { type: 'number', min: 0, step: 'any', placeholder: 'W' })}
                        ×{field(form, setForm, 'height_in', 'Height in inches', { type: 'number', min: 0, step: 'any', placeholder: 'H' })}
                      </span>
                    </td>
                    <td>
                      <form className="row-actions" onSubmit={(e) => void saveEdit(e, l)}>
                        <button type="submit" className="btn primary" disabled={!!busy}>
                          {busy === `save-${l.id}` ? 'Saving…' : 'Save'}
                        </button>
                        <button type="button" className="btn ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={l.id} className={l.included ? undefined : 'out'}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Price ${l.description}`}
                        checked={l.included}
                        disabled={!edit || !!busy}
                        onChange={() => void run(`inc-${l.id}`, () => updateTakeoffLine(l.id, { included: !l.included }))}
                      />
                    </td>
                    <td>
                      <Pill tone={STATUS_PILL[l.status][0]}>{STATUS_PILL[l.status][1]}</Pill>
                    </td>
                    <td className="mono">{l.tag || '—'}</td>
                    <td>
                      <b style={{ fontWeight: 600 }}>{l.description}</b>
                      {(l.location || l.note) && (
                        <span className="small muted" style={{ display: 'block' }}>
                          {[l.location, l.note].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </td>
                    <td>{TAKEOFF_CATEGORY_LABELS[l.category]}</td>
                    <td className="right num">{l.quantity.toLocaleString('en-US')}</td>
                    <td>{l.unit}</td>
                    <td className="small">{sizeOf(l.width_in, l.height_in) || '—'}</td>
                    <td>
                      {edit && (
                        <span className="row-actions">
                          {l.status === 'ai' && (
                            <button type="button" className="btn" disabled={!!busy} aria-label={`Mark ${l.description} checked`} onClick={() => void run(`ok-${l.id}`, () => updateTakeoffLine(l.id, { status: 'ok' }))}>
                              ✓
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn${l.status === 'review' ? ' primary' : ''}`}
                            disabled={!!busy}
                            onClick={() => {
                              setEditing(l.id);
                              setForm(toForm(l));
                            }}
                          >
                            {l.status === 'review' ? 'Fix' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="btn ghost"
                            aria-label={`Remove ${l.description}`}
                            disabled={!!busy}
                            onClick={() => setConfirm({ text: `Remove “${l.description}” and its estimate costs?`, label: 'Remove', run: () => run(`del-${l.id}`, () => deleteTakeoffLine(l.id)) })}
                          >
                            ×
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ),
              )}
              {!lines.length && (
                <tr>
                  <td colSpan={9} className="empty">
                    Nothing on the takeoff yet. Read a plan with AI, or type the items below.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {edit && (
          <form className="takeoff-add" onSubmit={(e) => void add(e)} aria-label="Add an item">
            {field(adding, setAdding, 'tag', 'New item tag', { placeholder: 'Tag (W1)' })}
            {field(adding, setAdding, 'description', 'New item', { placeholder: 'Item, e.g. Fixed window, aluminum, low-E' })}
            {category(adding, setAdding)}
            {field(adding, setAdding, 'quantity', 'New item quantity', { type: 'number', min: 0, step: 'any', className: 'input cell right' })}
            {field(adding, setAdding, 'unit', 'New item unit')}
            <button type="submit" className="btn" disabled={!!busy}>
              {busy === 'add' ? 'Adding…' : 'Add item'}
            </button>
          </form>
        )}
      </section>

      <Bar text={left ? `${left} item${left === 1 ? '' : 's'} still need${left === 1 ? 's' : ''} checking. You can start the estimate anyway.` : lines.length ? 'Every item is checked.' : 'Add items to start the estimate.'}>
        {lines.length > 0 && (
          <Link className={`btn${left ? '' : ' primary'}`} to={`/vendor/projects/${p.id}/estimate`}>
            Estimate →
          </Link>
        )}
      </Bar>
    </div>
  );
}
