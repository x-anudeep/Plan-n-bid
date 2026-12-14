import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createBidRequest, listProjects, listProposals, listSuppliers, type BidItem, type Profile, type ProjectListItem } from '../../lib/api';
import { ErrorBanner, Loading, PageHeader, TYPE_LABELS, errorMessage, useLoad } from '../../app/ui';
import { itemsFromLines } from './bidMath';
import '../vendor/vendor.css';

const blankItem = (): BidItem => ({ item: '', quantity: 1, unit: 'ea', spec: '' });
const supplierLabel = (s: Profile) => s.company_name || s.full_name || s.email;
const supplierInfo = (s: Profile) => {
  const d = s.data as { materials?: string[]; service_area?: string };
  return [d.materials?.join(', '), d.service_area].filter(Boolean).join(' · ');
};

/** Vendor: ask suppliers to price materials (handoff BidNew). `?project=` preselects the project. */
export default function NewBidRequestPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { data, error: loadError, reload } = useLoad(async () => {
    const [projects, suppliers] = await Promise.all([listProjects(), listSuppliers()]);
    return { projects: projects.filter((p) => p.status !== 'draft' && p.status !== 'closed'), suppliers };
  }, []);
  const [projectId, setProjectId] = useState(params.get('project') ?? '');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [items, setItems] = useState<BidItem[]>([blankItem()]);
  const [picked, setPicked] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const project: ProjectListItem | undefined = data?.projects.find((p) => p.id === projectId);
  useEffect(() => {
    if (project && !title) setTitle(`Materials for ${project.title}`);
    // Only when the project changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  if (!data) return <Loading error={loadError} onRetry={() => void reload()} what="Loading…" />;

  const clean = items.filter((i) => i.item.trim()).map((i) => ({ item: i.item.trim(), quantity: Number(i.quantity) || 0, unit: i.unit?.trim() || 'ea', ...(i.spec?.trim() ? { spec: i.spec.trim() } : {}) }));
  const problems = [
    !projectId && 'Pick a project.',
    !title.trim() && 'Give the request a title.',
    !clean.length && 'Add at least one item.',
    !picked.length && 'Invite at least one supplier.',
  ].filter(Boolean) as string[];
  const setItem = (i: number, patch: Partial<BidItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function copyFromProposal() {
    setNote(null);
    try {
      const mine = (await listProposals(projectId)).sort((a, b) => b.version_number - a.version_number)[0];
      const from = itemsFromLines(mine?.data?.lines);
      if (!from.length) {
        setNote('Your proposal for this project has no line items yet.');
        return;
      }
      setItems(from);
      setNote(`Copied ${from.length} item${from.length === 1 ? '' : 's'} from proposal v${mine!.version_number}. Adjust them to the materials you need.`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function send() {
    setTried(true);
    if (problems.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const br = await createBidRequest({ project_id: projectId, title: title.trim(), items: clean, due_date: due || null, supplier_ids: picked });
      navigate(`/vendor/bids/${br.id}`, { state: { ok: `Sent to ${picked.length} supplier${picked.length === 1 ? '' : 's'}. They’ve been emailed.` } });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Link to="/vendor/bids" className="back-link">
        ← Bid requests
      </Link>
      <PageHeader title="New bid request" kicker="Vendor · raw materials" sub="Suppliers see the items, the project’s plans and address, never the client’s details." />
      {error && <ErrorBanner error={error} />}
      <div className="form-grid" style={{ maxWidth: 980 }}>
        <section className="form-section">
          <h2>
            <span className="step">01</span> Project
          </h2>
          <div className="fields">
            <label className="field">
              <span>Project</span>
              <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Pick a project…</option>
                {data.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} · {TYPE_LABELS[p.type]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Title</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              <span>Bids due (optional)</span>
              <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
          </div>
        </section>
        <section className="form-section">
          <h2>
            <span className="step">02</span> Items
          </h2>
          {projectId && (
            <div className="row-actions" style={{ marginBottom: 10 }}>
              <button type="button" className="btn" onClick={() => void copyFromProposal()}>
                Copy from my proposal
              </button>
              {note && <span className="small muted">{note}</span>}
            </div>
          )}
          <div className="table-wrap">
            <table className="data lines" aria-label="Items">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col" className="right" style={{ width: 90 }}>
                    Qty
                  </th>
                  <th scope="col" style={{ width: 80 }}>
                    Unit
                  </th>
                  <th scope="col">Spec (optional)</th>
                  <th scope="col" style={{ width: 40 }}>
                    <span className="vh">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={i}>
                    <td>
                      <input className="input cell" value={it.item} aria-label={`Item ${i + 1}`} onChange={(e) => setItem(i, { item: e.target.value })} placeholder="e.g. Tempered glass 36×48 ¼″" />
                    </td>
                    <td>
                      <input className="input cell right" type="number" min={0} step="any" value={it.quantity} aria-label={`Quantity ${i + 1}`} onChange={(e) => setItem(i, { quantity: e.target.value === '' ? 0 : Number(e.target.value) })} />
                    </td>
                    <td>
                      <input className="input cell" value={it.unit ?? ''} aria-label={`Unit ${i + 1}`} onChange={(e) => setItem(i, { unit: e.target.value })} />
                    </td>
                    <td>
                      <input className="input cell" value={it.spec ?? ''} aria-label={`Spec ${i + 1}`} onChange={(e) => setItem(i, { spec: e.target.value })} />
                    </td>
                    <td>
                      <button type="button" className="btn ghost" aria-label={`Remove item ${i + 1}`} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn" style={{ marginTop: 10 }} onClick={() => setItems([...items, blankItem()])}>
            Add item
          </button>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Once a supplier bids, the items are locked. To change them, close the request and send a new one.
          </p>
        </section>
        <section className="form-section">
          <h2>
            <span className="step">03</span> Suppliers <span className="count small muted">{picked.length} picked</span>
          </h2>
          {data.suppliers.length ? (
            <ul className="docs" aria-label="Suppliers">
              {data.suppliers.map((s) => (
                <li key={s.id}>
                  <label className="check grow">
                    <input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]))} />
                    <span>
                      <b>{supplierLabel(s)}</b>
                      <span className="small muted" style={{ display: 'block' }}>
                        {supplierInfo(s) || s.email}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No approved suppliers yet. An admin approves suppliers after they sign up.</p>
          )}
        </section>
        {tried && problems.length > 0 && (
          <p className="error-text" role="alert">
            {problems.join(' ')}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn primary" disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send to suppliers'}
          </button>
        </div>
      </div>
    </div>
  );
}
