import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../app/session/useSession';
import { projectsApi, type Estimator, type Home, type Project } from './api';
import {
  AssignSelect,
  ErrorBanner,
  Kpi,
  PageHeader,
  errorMessage,
  formatCompactMoney,
  formatDue,
  formatMoney,
  useToast,
} from './ui';

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** Home: counts, "Assign new projects" with Assign… + Undo, and each estimator's load. */
export default function HomePage() {
  const { user, can } = useSession();
  const manage = can('projects.manage');
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      setHome(await projectsApi.home());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function assign(p: Project, estimatorId: string | null) {
    setBusy(p.id);
    try {
      const updated = await projectsApi.assign(p.id, estimatorId);
      await load();
      if (estimatorId) {
        toast.show({
          text: `${updated.number} assigned to ${updated.estimator?.name ?? 'estimator'}.`,
          action: { label: 'Undo', run: () => void assign(updated, null) },
        });
      } else {
        toast.show({ text: `${updated.number} is unassigned again.` });
      }
    } catch (e) {
      toast.show({ text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  const first = user?.name.split(' ')[0] ?? '';
  const c = home?.counts;

  return (
    <>
      <PageHeader
        title={`${greeting()}${first ? `, ${first}` : ''}`}
        sub={manage ? "Here's what needs you today." : 'Your projects at a glance.'}
        actions={
          manage && (
            <Link className="btn primary" to="/projects/new">
              + New project
            </Link>
          )
        }
      />
      {error && <ErrorBanner error={error} onRetry={() => void load()} />}

      <section className="kpis" aria-label="Summary" aria-busy={!home}>
        <Kpi label="New, unassigned" value={c ? c.new_unassigned : '–'} tone={c && c.new_unassigned > 0 ? 'orange' : undefined} />
        <Kpi label="Due this week" value={c ? c.due_this_week : '–'} />
        <Kpi label="Waiting on customer" value={c ? c.waiting_on_customer : '–'} />
        <Kpi label="Quoted, awaiting decision" value={c ? formatCompactMoney(c.quoted_awaiting_value) : '–'} />
        <Kpi
          label="Accepted, last 30 days"
          value={c ? c.accepted_30d_count : '–'}
          hint={c ? formatMoney(c.accepted_30d_value) : undefined}
          tone="green"
        />
      </section>

      {manage ? (
        <div className="home-grid">
          <section aria-labelledby="assign-title">
            <h2 id="assign-title" className="section-title">
              Assign new projects <span className="count">{home?.assign.length ?? ''}</span>
            </h2>
            <ul className="rows">
              {home && home.assign.length === 0 && <li className="empty">Every new project has an estimator. Nice.</li>}
              {!home && !error && <li className="empty">Loading…</li>}
              {home?.assign.map((p) => (
                <li key={p.id}>
                  <div className="grow">
                    <div className="title">
                      <span className="num">{p.number}</span> {p.name}
                    </div>
                    <div className="meta">
                      {p.customer?.name ?? 'No customer'} · due {formatDue(p.due_at)}
                      {p.value != null && ` · ${formatMoney(p.value, p.value_is_estimate)}`}
                    </div>
                  </div>
                  <AssignSelect
                    estimators={home.estimators}
                    value={null}
                    disabled={busy === p.id}
                    label={`Assign ${p.number}…`}
                    onChange={(id) => id && void assign(p, id)}
                  />
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="load-title">
            <h2 id="load-title" className="section-title">
              Estimator load
            </h2>
            <EstimatorLoad estimators={home?.estimators ?? []} loading={!home} />
            <p style={{ marginTop: 16 }}>
              <Link to="/projects">See all projects →</Link>
            </p>
          </section>
        </div>
      ) : (
        <p>
          <Link className="btn" to="/my-projects">
            Go to my projects
          </Link>
        </p>
      )}
      {toast.view}
    </>
  );
}

function EstimatorLoad({ estimators, loading }: { estimators: Estimator[]; loading: boolean }) {
  const max = Math.max(5, ...estimators.map((e) => e.open_count));
  return (
    <ul className="rows">
      {loading && <li className="empty">Loading…</li>}
      {!loading && estimators.length === 0 && <li className="empty">No estimators yet. Invite them from Team.</li>}
      {estimators.map((e) => (
        <li key={e.id}>
          <div className="grow">
            <div className="title">{e.name}</div>
            <div className="load-bar">
              <div className="load-bar__track" aria-hidden>
                <div className="load-bar__fill" style={{ width: `${(e.open_count / max) * 100}%` }} />
              </div>
              <span className="num">{e.open_count} open</span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
