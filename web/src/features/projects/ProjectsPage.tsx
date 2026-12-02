import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '../../app/session/useSession';
import { STAGES, STAGE_LABELS, projectsApi, type Estimator, type Project, type Stage } from './api';
import { ProjectsTable } from './ProjectsTable';
import { ErrorBanner, PageHeader, errorMessage, useDebounced, useToast } from './ui';
import { useProjectList } from './useProjectList';

/** All projects: counts, search (debounced, in the URL), estimator and stage filters, table, assign, export. */
export default function ProjectsPage() {
  const { can } = useSession();
  const manage = can('projects.manage');
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const stage = (params.get('stage') ?? '') as Stage | '';
  const estimator = params.get('estimator') ?? '';

  // Search box: local state, pushed to the URL after typing stops.
  const [text, setText] = useState(q);
  const debounced = useDebounced(text, 300);
  useEffect(() => {
    if (debounced.trim() === q) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (debounced.trim()) next.set('q', debounced.trim());
        else next.delete('q');
        return next;
      },
      { replace: true },
    );
  }, [debounced, q, setParams]);

  function setParam(k: string, v: string) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v) next.set(k, v);
      else next.delete(k);
      return next;
    });
  }

  const filters = useMemo(
    () => ({ q: q || undefined, stage: stage ? [stage] : undefined, estimator: estimator || undefined }),
    [q, stage, estimator],
  );
  const list = useProjectList(filters);

  const [estimators, setEstimators] = useState<Estimator[]>([]);
  useEffect(() => {
    if (manage) projectsApi.estimators().then(setEstimators, () => setEstimators([]));
  }, [manage]);

  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  async function assign(p: Project, estimatorId: string | null) {
    setBusy(p.id);
    const prev = p.estimator_id;
    try {
      const updated = await projectsApi.assign(p.id, estimatorId);
      list.replace(updated);
      projectsApi.estimators().then(setEstimators, () => undefined);
      toast.show({
        text: estimatorId ? `${updated.number} assigned to ${updated.estimator?.name}.` : `${updated.number} unassigned.`,
        action: {
          label: 'Undo',
          run: () => void projectsApi.assign(p.id, prev).then((u) => list.replace(u), (e) => toast.show({ text: errorMessage(e) })),
        },
      });
    } catch (e) {
      toast.show({ text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  const [exporting, setExporting] = useState(false);
  async function exportCsv() {
    setExporting(true);
    try {
      await projectsApi.exportCsv(filters);
    } catch (e) {
      toast.show({ text: errorMessage(e) });
    } finally {
      setExporting(false);
    }
  }

  const c = list.counts;
  return (
    <>
      <PageHeader
        title="All projects"
        sub={c ? `${c.total} project${c.total === 1 ? '' : 's'} · ${c.unassigned} unassigned` : ' '}
        actions={
          <>
            <button type="button" className="btn" onClick={() => void exportCsv()} disabled={exporting}>
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
            {manage && (
              <Link className="btn primary" to="/projects/new">
                + New project
              </Link>
            )}
          </>
        }
      />

      <div className="tabs" role="group" aria-label="Stage">
        <button type="button" aria-pressed={!stage} onClick={() => setParam('stage', '')}>
          All<span className="n">{c?.total ?? ''}</span>
        </button>
        {STAGES.map((s) => (
          <button key={s} type="button" aria-pressed={stage === s} onClick={() => setParam('stage', s)}>
            {STAGE_LABELS[s]}
            <span className="n">{c?.by_stage[s] ?? ''}</span>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <input
          className="input search"
          type="search"
          placeholder="Search number, project or customer"
          aria-label="Search projects"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <select className="select" aria-label="Estimator" value={estimator} onChange={(e) => setParam('estimator', e.target.value)}>
          <option value="">All estimators</option>
          <option value="me">Assigned to me</option>
          {manage && <option value="unassigned">Unassigned</option>}
          {estimators.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <select className="select" aria-label="Stage filter" value={stage} onChange={(e) => setParam('stage', e.target.value)}>
          <option value="">All stages</option>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {list.error && <ErrorBanner error={list.error} onRetry={() => void list.reload()} />}

      <ProjectsTable
        items={list.items}
        estimators={manage ? estimators : undefined}
        onAssign={manage ? (p, id) => void assign(p, id) : undefined}
        busyId={busy}
        loading={list.loading}
        empty={q || stage || estimator ? 'No projects match these filters.' : 'No projects yet.'}
      />
      <div className="table-foot">
        <span>
          Showing {list.items.length}
          {c ? ` of ${stage ? c.by_stage[stage] : c.total}` : ''}
        </span>
        {list.hasMore && (
          <button type="button" className="btn" onClick={() => void list.loadMore()} disabled={list.loading}>
            Load more
          </button>
        )}
      </div>
      {toast.view}
    </>
  );
}
