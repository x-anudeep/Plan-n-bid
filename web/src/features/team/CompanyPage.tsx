import { useEffect, useState } from 'react';
import { getMyOrg, updateMyOrg, type Org, type OrgProfile } from '../../lib/api';
import { useSession } from '../../app/session/useSession';
import { ErrorBanner, Loading, PageHeader, Sheet, WhyVendor, errorMessage, useLoad, useToast } from '../../app/ui';
import { TeamTabs } from './TeamTabs';
import './team.css';

type Form = { name: string; city: string; profile: Required<OrgProfile> };
const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
const EMPTY: Required<OrgProfile> = { about: '', stats: [], certifications: [], products: [], differentiators: [], projects: [], warranty: '', safety: '' };

function toForm(o: Org): Form {
  return { name: o.name, city: o.city ?? '', profile: { ...EMPTY, ...o.profile } };
}
/** Drops empty rows so the quotation never shows blank blocks. */
function clean(p: Required<OrgProfile>): OrgProfile {
  return {
    about: p.about.trim() || undefined,
    stats: p.stats.filter((s) => s.value.trim() && s.label.trim()),
    certifications: p.certifications.filter(Boolean),
    products: p.products.filter(Boolean),
    differentiators: p.differentiators.filter((d) => d.title.trim()),
    projects: p.projects.filter((x) => x.name.trim()),
    warranty: p.warranty.trim() || undefined,
    safety: p.safety.trim() || undefined,
  };
}

/** Company page: name, city and the "Why <company>" page every quotation carries (prototype Quotation, page 2). */
export default function CompanyPage() {
  const { can, refresh } = useSession();
  const editable = can('team.manage');
  const { data, error, reload } = useLoad(() => getMyOrg(), []);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (data) setForm(toForm(data));
  }, [data]);

  if (!data || !form) return <Loading error={error} onRetry={() => void reload()} what="Loading your company…" />;
  const p = form.profile;
  const set = (patch: Partial<Required<OrgProfile>>) => setForm({ ...form, profile: { ...p, ...patch } });
  const dirty = JSON.stringify(toForm(data)) !== JSON.stringify(form);

  const save = async () => {
    setBusy(true);
    setSaveError(null);
    try {
      await updateMyOrg({ name: form.name.trim(), city: form.city.trim() || null, profile: clean(p) });
      await reload();
      await refresh(); // the header shows the company name
      toast.show({ text: 'Saved. New quotations show this page.' });
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <TeamTabs />
      <PageHeader
        kicker="Company"
        title={data.name}
        sub="Customers see this as page 2 of every quotation you send. Keep it short and true."
        actions={
          editable ? (
            <button type="button" className="btn primary" disabled={!dirty || busy || !form.name.trim()} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          ) : null
        }
      />
      {saveError && <ErrorBanner error={saveError} />}
      {!editable && <p className="banner banner--info">Only your team admin can change the company page.</p>}

      <div className="company-form">
        <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 24, minWidth: 0 }}>
          <section>
            <Sheet>Company</Sheet>
            <div className="fields">
              <label className="field">
                <span>Name</span>
                <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="field">
                <span>City</span>
                <input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Phoenix, Arizona" />
              </label>
            </div>
          </section>
          <section>
            <Sheet>About</Sheet>
            <label className="field">
              <span>Two or three sentences: what you do and for whom</span>
              <textarea className="input" rows={3} value={p.about} onChange={(e) => set({ about: e.target.value })} />
            </label>
          </section>
          <section>
            <Sheet right="Up to 4">Numbers</Sheet>
            <div className="list-rows">
              {p.stats.map((s, i) => (
                <div key={i} className="list-row">
                  <input className="input" aria-label={`Number ${i + 1}`} value={s.value} placeholder="1,200+" onChange={(e) => set({ stats: p.stats.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
                  <input className="input" aria-label={`What number ${i + 1} counts`} value={s.label} placeholder="openings installed" onChange={(e) => set({ stats: p.stats.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                  <button type="button" className="btn ghost" aria-label={`Remove number ${i + 1}`} onClick={() => set({ stats: p.stats.filter((_, j) => j !== i) })}>
                    ×
                  </button>
                </div>
              ))}
              {p.stats.length < 4 && (
                <button type="button" className="btn ghost" style={{ justifySelf: 'start' }} onClick={() => set({ stats: [...p.stats, { value: '', label: '' }] })}>
                  + Add a number
                </button>
              )}
            </div>
          </section>
          <section className="fields">
            <label className="field">
              <span>Certifications, one per line</span>
              <textarea className="input" rows={4} value={p.certifications.join('\n')} onChange={(e) => set({ certifications: lines(e.target.value) })} />
            </label>
            <label className="field">
              <span>What you supply, one per line</span>
              <textarea className="input" rows={4} value={p.products.join('\n')} onChange={(e) => set({ products: lines(e.target.value) })} />
            </label>
          </section>
          <section>
            <Sheet>Why teams pick you</Sheet>
            <div className="list-rows">
              {p.differentiators.map((d, i) => (
                <div key={i} className="list-row">
                  <input className="input" aria-label={`Reason ${i + 1}`} value={d.title} placeholder="One contact" onChange={(e) => set({ differentiators: p.differentiators.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
                  <input className="input" aria-label={`Reason ${i + 1} details`} value={d.text} placeholder="Your estimator stays your contact until the job is done." onChange={(e) => set({ differentiators: p.differentiators.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                  <button type="button" className="btn ghost" aria-label={`Remove reason ${i + 1}`} onClick={() => set({ differentiators: p.differentiators.filter((_, j) => j !== i) })}>
                    ×
                  </button>
                </div>
              ))}
              <button type="button" className="btn ghost" style={{ justifySelf: 'start' }} onClick={() => set({ differentiators: [...p.differentiators, { title: '', text: '' }] })}>
                + Add a reason
              </button>
            </div>
          </section>
          <section>
            <Sheet>Similar projects you’ve delivered</Sheet>
            <div className="list-rows">
              {p.projects.map((x, i) => (
                <div key={i} className="list-row three">
                  <input className="input" aria-label={`Project ${i + 1}`} value={x.name} placeholder="Desert Ridge Clinic" onChange={(e) => set({ projects: p.projects.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
                  <input className="input" aria-label={`Project ${i + 1} year`} value={x.year ?? ''} placeholder="2025" onChange={(e) => set({ projects: p.projects.map((y, j) => (j === i ? { ...y, year: e.target.value } : y)) })} />
                  <input className="input" aria-label={`Project ${i + 1} scope`} value={x.scope ?? ''} placeholder="62 windows, storefront, 41 doors" onChange={(e) => set({ projects: p.projects.map((y, j) => (j === i ? { ...y, scope: e.target.value } : y)) })} />
                  <button type="button" className="btn ghost" aria-label={`Remove project ${i + 1}`} onClick={() => set({ projects: p.projects.filter((_, j) => j !== i) })}>
                    ×
                  </button>
                </div>
              ))}
              <button type="button" className="btn ghost" style={{ justifySelf: 'start' }} onClick={() => set({ projects: [...p.projects, { name: '', year: '', scope: '' }] })}>
                + Add a project
              </button>
            </div>
          </section>
          <section className="fields">
            <label className="field">
              <span>Warranty</span>
              <textarea className="input" rows={2} value={p.warranty} onChange={(e) => set({ warranty: e.target.value })} />
            </label>
            <label className="field">
              <span>Safety</span>
              <textarea className="input" rows={2} value={p.safety} onChange={(e) => set({ safety: e.target.value })} />
            </label>
          </section>
        </fieldset>
        <aside className="preview" aria-label="Preview">
          <Sheet right="As customers see it">Quotation · page 2</Sheet>
          <div className="qdoc">
            <WhyVendor org={{ name: form.name || data.name, city: form.city || null, profile: clean(p) }} />
          </div>
        </aside>
      </div>
      {toast.view}
    </div>
  );
}
