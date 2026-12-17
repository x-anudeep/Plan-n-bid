import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  createProposal,
  deleteDraftProposal,
  draftProposalText,
  getProject,
  getProposal,
  listProposals,
  listRateCards,
  sendProposal,
  updateDraftProposal,
  withdrawProposal,
  type Proposal,
  type ProposalData,
  type RateCard,
} from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { ConfirmBar, ErrorBanner, Loading, PageHeader, ProposalView, StatusTag, errorMessage, formatDate, formatMoney, printQuotation, useLoad } from '../../app/ui';
import { LinesEditor } from './LinesEditor';
import { applyRateCard, cleanLines, linesTotal, nextVersionInput } from './proposalMath';
import './vendor.css';

type Draft = { data: ProposalData; valid_until: string; currency: string; manualAmount: string };
const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'MXN'];

const toDraft = (p: Proposal): Draft => ({
  data: { ...p.data, lines: p.data?.lines?.map((l) => ({ ...l })) ?? [] },
  valid_until: p.valid_until ?? '',
  currency: p.currency,
  manualAmount: !p.data?.lines?.length && p.amount != null ? String(p.amount) : '',
});

/** The amount saved with the proposal: the lines' total, or the typed amount when there are no lines. */
function amountOf(d: Draft): number | null {
  const lines = cleanLines(d.data.lines ?? []);
  if (lines.length) return linesTotal(lines);
  return d.manualAmount.trim() === '' ? null : Number(d.manualAmount);
}

/** Starts the next version from `latest` and opens it. Shared with the project page. */
export async function reviseProposal(latest: Proposal) {
  return createProposal(nextVersionInput(latest));
}

/** Vendor: write a proposal version, preview it as the client will see it, send it (handoff V3Estimate + V3Proposal). */
export default function ProposalEditorPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { can } = useSession();
  const { data, error: loadError, reload } = useLoad(async () => {
    const proposal = await getProposal(id);
    const [versions, cards, project] = await Promise.all([
      listProposals(proposal.project_id),
      can('ratecard.manage') ? listRateCards() : Promise.resolve([] as RateCard[]),
      getProject(proposal.project_id).catch(() => null),
    ]);
    const customer = project?.client?.company_name || project?.client?.full_name || null;
    return { proposal, versions: versions.sort((a, b) => b.version_number - a.version_number), cards: cards.filter((c) => c.is_active), customer, address: project?.address ?? null };
  }, [id]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preview, setPreview] = useState(false);
  const [card, setCard] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>((location.state as { ok?: string } | null)?.ok ?? null);
  const [confirm, setConfirm] = useState<'send' | 'delete' | 'withdraw' | 'ai' | null>(null);
  const [aiOff, setAiOff] = useState<string | null>(null);

  if (!data) return <Loading error={loadError} onRetry={() => void reload()} what="Loading the proposal…" />;
  const { proposal: p, versions, cards, customer, address } = data;
  const isDraft = p.status === 'draft';
  const d = draft ?? toDraft(p);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(toDraft(p));
  const amount = amountOf(d);
  const latest = versions[0];
  const projectOpen = p.project?.status === 'submitted' || p.project?.status === 'quoted';
  const set = (patch: Partial<Draft>) => setDraft({ ...d, ...patch });
  const setData = (patch: Partial<ProposalData>) => set({ data: { ...d.data, ...patch } });
  const pendingRevision = versions.find((v) => v.status === 'revision_requested');

  async function run(label: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(label);
    setError(null);
    setOk(null);
    try {
      await fn();
      if (done) setOk(done);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  const save = async () => {
    await updateDraftProposal(p.id, {
      data: { ...d.data, lines: cleanLines(d.data.lines ?? []), highlights: (d.data.highlights ?? []).map((h) => h.trim()).filter(Boolean) },
      amount,
      currency: d.currency,
      valid_until: d.valid_until || null,
    });
    setDraft(null);
    await reload();
  };

  /** Claude writes the letter, the reasons and the scope from the saved draft and the company page; nothing is sent. */
  const writeWithAi = () =>
    run(
      'Writing the letter…',
      async () => {
        setAiOff(null);
        const base = d; // what's on screen now (saved first, so the AI reads the current lines)
        if (dirty) await save();
        try {
          const t = await draftProposalText(p.id);
          setDraft({ ...base, data: { ...base.data, cover_letter: t.cover_letter, highlights: t.highlights, scope: t.scope || base.data.scope } });
        } catch (e) {
          const msg = errorMessage(e);
          if (/switched on/i.test(msg)) {
            setAiOff(msg);
            return;
          }
          throw e;
        }
      },
      'Drafted the letter, the reasons and the scope. Read them, change anything, then save.',
    );
  const card_ = cards.find((c) => c.id === card);
  const preparedView = { ...p, amount, currency: d.currency, valid_until: d.valid_until || null, data: { ...d.data, lines: cleanLines(d.data.lines ?? []) } };

  return (
    <div className="stack">
      <Link to={`/vendor/projects/${p.project_id}`} className="back-link">
        ← {p.project?.title ?? 'Project'}
      </Link>
      <PageHeader
        title={`Proposal v${p.version_number}`}
        kicker={`${p.project?.title ?? ''}${isDraft ? ' · draft, only you see it' : ''}`}
        actions={<StatusTag kind="proposal" status={p.status} viewer="vendor" />}
      />
      {ok && (
        <div className="banner banner--ok" role="status">
          {ok}
        </div>
      )}
      {error && <ErrorBanner error={error} />}
      {pendingRevision && (isDraft || pendingRevision.id === p.id) && pendingRevision.decision_note && (
        <div className="banner banner--warn">
          <span>
            <b>The client asked for a revision of v{pendingRevision.version_number}:</b> {pendingRevision.decision_note}
          </span>
        </div>
      )}
      {confirm === 'send' && (
        <ConfirmBar
          text={`Send v${p.version_number} for ${formatMoney(amount, d.currency)}? The client is emailed, and a sent version can’t be edited (revise with a new version).`}
          label="Send proposal"
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() =>
            void run(
              'Sending…',
              async () => {
                if (dirty) await save();
                await sendProposal(p.id);
                await reload();
              },
              'Sent. The client has been emailed.',
            )
          }
        />
      )}
      {confirm === 'ai' && (
        <ConfirmBar
          text="Replace your letter, reasons and scope with a new AI draft?"
          label="Write it again"
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void writeWithAi()}
        />
      )}
      {confirm === 'delete' && (
        <ConfirmBar
          text="Delete this draft?"
          label="Delete draft"
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() =>
            void run('Deleting…', async () => {
              await deleteDraftProposal(p.id);
              navigate(`/vendor/projects/${p.project_id}`, { replace: true });
            })
          }
        />
      )}
      {confirm === 'withdraw' && (
        <ConfirmBar
          text={`Withdraw v${p.version_number}? The client is emailed and can no longer accept it.`}
          label="Withdraw"
          busy={!!busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() =>
            void run(
              'Withdrawing…',
              async () => {
                await withdrawProposal(p.id);
                await reload();
              },
              'Withdrawn.',
            )
          }
        />
      )}

      <div className="two-col">
        <div className="stack">
          {isDraft && !preview ? (
            <>
              <section className="form-section">
                <h2>
                  <span className="step">00</span> Letter to the customer
                </h2>
                <p className="small muted" style={{ marginTop: 0 }}>
                  Opens the quotation: why your company fits this job, and your price. AI drafts it from your company page, the request and the line items;
                  you edit it before sending.
                </p>
                {aiOff && <div className="banner banner--info">{aiOff}</div>}
                <div className="row-actions" style={{ marginBottom: 12 }}>
                  <button type="button" className="btn primary" disabled={!!busy} onClick={() => (d.data.cover_letter?.trim() ? setConfirm('ai') : void writeWithAi())}>
                    {busy === 'Writing the letter…' ? 'Writing…' : d.data.cover_letter?.trim() ? 'Write again with AI' : 'Write with AI'}
                  </button>
                </div>
                <label className="field">
                  <span>Letter</span>
                  <textarea className="input" rows={8} value={d.data.cover_letter ?? ''} onChange={(e) => setData({ cover_letter: e.target.value })} placeholder="Dear …, thank you for asking us to price …" />
                </label>
                <label className="field" style={{ marginTop: 12 }}>
                  <span>Why us for this project (one reason per line)</span>
                  <textarea
                    className="input"
                    rows={5}
                    value={(d.data.highlights ?? []).join('\n')}
                    onChange={(e) => setData({ highlights: e.target.value.split('\n') })}
                    placeholder={'We installed 62 windows and the storefront at Desert Ridge Clinic.\nOne estimator stays your contact until the last unit is in.'}
                  />
                </label>
              </section>
              <section className="form-section">
                <h2>
                  <span className="step">01</span> Line items
                </h2>
                {cards.length > 0 && (
                  <div className="row-actions" style={{ marginBottom: 12 }}>
                    <select className="select" value={card} onChange={(e) => setCard(e.target.value)} aria-label="Rate card">
                      <option value="">Rate card…</option>
                      {cards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.items.length})
                        </option>
                      ))}
                    </select>
                    {card_ && (
                      <>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            const r = applyRateCard(d.data.lines ?? [], card_);
                            setData({ lines: r.lines });
                            setOk(r.matched ? `Priced ${r.matched} line${r.matched === 1 ? '' : 's'} from ${card_.name}.` : `No line matches an item on ${card_.name}.`);
                          }}
                        >
                          Apply prices
                        </button>
                        <select
                          className="select"
                          value=""
                          aria-label="Add item from rate card"
                          onChange={(e) => {
                            const item = card_.items[Number(e.target.value)];
                            if (item) setData({ lines: [...(d.data.lines ?? []), { description: item.item, quantity: 1, unit: item.unit, unit_price: Number(item.price) || 0 }] });
                          }}
                        >
                          <option value="">Add item…</option>
                          {card_.items.map((it, i) => (
                            <option key={i} value={i}>
                              {it.item} · {formatMoney(Number(it.price), card_.currency)}/{it.unit}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </div>
                )}
                <LinesEditor lines={d.data.lines ?? []} currency={d.currency} onChange={(lines) => setData({ lines })} disabled={!!busy} />
              </section>
              <section className="form-section">
                <h2>
                  <span className="step">02</span> Terms
                </h2>
                <div className="fields">
                  <label className="field">
                    <span>Valid until</span>
                    <input className="input" type="date" value={d.valid_until} onChange={(e) => set({ valid_until: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Currency</span>
                    <select className="select" value={d.currency} onChange={(e) => set({ currency: e.target.value })}>
                      {CURRENCIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  {!cleanLines(d.data.lines ?? []).length && (
                    <label className="field">
                      <span>Total (no line items)</span>
                      <input className="input" type="number" min={0} step="0.01" value={d.manualAmount} onChange={(e) => set({ manualAmount: e.target.value })} />
                    </label>
                  )}
                </div>
                <label className="field" style={{ marginTop: 12 }}>
                  <span>Scope</span>
                  <textarea className="input" value={d.data.scope ?? ''} onChange={(e) => setData({ scope: e.target.value })} placeholder="What this proposal covers." />
                </label>
                <label className="field" style={{ marginTop: 12 }}>
                  <span>Assumptions and notes</span>
                  <textarea className="input" value={d.data.notes ?? ''} onChange={(e) => setData({ notes: e.target.value })} />
                </label>
                <label className="field" style={{ marginTop: 12 }}>
                  <span>Not included · terms</span>
                  <textarea className="input" value={d.data.terms ?? ''} onChange={(e) => setData({ terms: e.target.value })} />
                </label>
              </section>
            </>
          ) : (
            <ProposalView proposal={isDraft ? preparedView : p} vendor={p.vendor} project={p.project ? { ...p.project, address } : null} viewer="vendor" org={p.org} customer={customer} />
          )}
        </div>

        <aside className="stack">
          <section className="card stack" style={{ gap: 12 }}>
            <div className="kicker">Total{isDraft ? '' : ' sent'}</div>
            <div className="disp" style={{ fontSize: 32 }}>
              {formatMoney(isDraft ? amount : p.amount, isDraft ? d.currency : p.currency)}
            </div>
            {isDraft ? (
              <>
                <button type="button" className="btn" disabled={!dirty || !!busy} onClick={() => void run('Saving…', save, 'Draft saved.')}>
                  {dirty ? 'Save draft' : 'Saved'}
                </button>
                <button type="button" className="btn" onClick={() => setPreview((v) => !v)}>
                  {preview ? 'Back to editing' : 'Preview as the client'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setPreview(true);
                    setTimeout(printQuotation, 50);
                  }}
                >
                  Download PDF
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!!busy || amount == null || !projectOpen || !can('proposal.create')}
                  title={amount == null ? 'Add line items or a total first.' : !projectOpen ? 'This project no longer takes proposals.' : undefined}
                  onClick={() => setConfirm('send')}
                >
                  Send to client
                </button>
                <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setConfirm('delete')}>
                  Delete draft
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn" onClick={printQuotation}>
                  Download PDF
                </button>
                {latest?.id === p.id && projectOpen && can('proposal.create') && (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!!busy}
                    onClick={() =>
                      void run('Creating the next version…', async () => {
                        const next = await reviseProposal(p);
                        navigate(`/vendor/proposals/${next.id}`, { state: { ok: `Started v${next.version_number} from v${p.version_number}.` } });
                      })
                    }
                  >
                    Revise (new version)
                  </button>
                )}
                {(p.status === 'sent' || p.status === 'revision_requested') && (
                  <button type="button" className="btn ghost" disabled={!!busy} onClick={() => setConfirm('withdraw')}>
                    Withdraw
                  </button>
                )}
              </>
            )}
            {busy && (
              <span className="small muted" role="status">
                {busy}
              </span>
            )}
          </section>
          <section className="card">
            <h2 className="small kicker" style={{ marginTop: 0 }}>
              Versions
            </h2>
            <ul className="docs">
              {versions.map((v) => (
                <li key={v.id}>
                  <span className="grow">
                    {v.id === p.id ? <b>v{v.version_number}</b> : <Link to={`/vendor/proposals/${v.id}`}>v{v.version_number}</Link>}{' '}
                    <span className="num">{formatMoney(v.amount, v.currency)}</span>
                    <span className="small muted" style={{ display: 'block' }}>
                      {v.sent_at ? `sent ${formatDate(v.sent_at)}` : 'not sent'}
                    </span>
                  </span>
                  <StatusTag kind="proposal" status={v.status} viewer="vendor" />
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
