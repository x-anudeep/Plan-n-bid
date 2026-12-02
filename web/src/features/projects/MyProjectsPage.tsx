import { useMemo, useState } from 'react';
import { useSession } from '../../app/session/useSession';
import { STAGES, STAGE_LABELS, type Stage } from './api';
import { ProjectsTable } from './ProjectsTable';
import { ErrorBanner, Kpi, PageHeader } from './ui';
import { useProjectList } from './useProjectList';

/** My projects: GET /projects?estimator=me, with counts by step. */
export default function MyProjectsPage() {
  const { user } = useSession();
  const [stage, setStage] = useState<Stage | ''>('');
  const filters = useMemo(() => ({ estimator: 'me', stage: stage ? [stage] : undefined, limit: 100 }), [stage]);
  const list = useProjectList(filters);
  const c = list.counts;
  const open = c ? c.total - c.by_stage.awarded - c.by_stage.lost : null;

  return (
    <>
      <PageHeader title="My projects" sub={user ? `Projects assigned to ${user.name}.` : undefined} />

      <section className="kpis" aria-label="By step">
        <Kpi label="Open" value={open ?? '–'} />
        <Kpi label="To take off" value={c ? c.by_stage.new + c.by_stage.takeoff : '–'} tone="orange" />
        <Kpi label="Estimating" value={c ? c.by_stage.estimate : '–'} />
        <Kpi label="Revision requested" value={c ? c.by_stage.revision_requested : '–'} tone="orange" />
        <Kpi label="Quoted, waiting" value={c ? c.by_stage.quotation_sent : '–'} />
        <Kpi label="Awarded" value={c ? c.by_stage.awarded : '–'} tone="green" />
      </section>

      <div className="tabs" role="group" aria-label="Stage">
        <button type="button" aria-pressed={!stage} onClick={() => setStage('')}>
          All<span className="n">{c?.total ?? ''}</span>
        </button>
        {STAGES.filter((s) => !c || c.by_stage[s] > 0 || stage === s).map((s) => (
          <button key={s} type="button" aria-pressed={stage === s} onClick={() => setStage(s)}>
            {STAGE_LABELS[s]}
            <span className="n">{c?.by_stage[s] ?? ''}</span>
          </button>
        ))}
      </div>

      {list.error && <ErrorBanner error={list.error} onRetry={() => void list.reload()} />}
      <ProjectsTable
        items={list.items}
        showEstimator={false}
        loading={list.loading}
        empty={stage ? 'Nothing at this step.' : 'No projects assigned to you yet.'}
      />
      {list.hasMore && (
        <div className="table-foot">
          <span />
          <button type="button" className="btn" onClick={() => void list.loadMore()} disabled={list.loading}>
            Load more
          </button>
        </div>
      )}
    </>
  );
}
