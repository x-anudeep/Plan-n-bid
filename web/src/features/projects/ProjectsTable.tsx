import type { Estimator, Project } from './api';
import { AssignSelect, StageTag, formatDue, formatMoney, isOverdue } from './ui';

type Props = {
  items: Project[];
  /** When set, the Estimator column becomes an Assign… dropdown (projects.manage). */
  estimators?: Estimator[];
  onAssign?: (p: Project, estimatorId: string | null) => void;
  busyId?: string | null;
  showEstimator?: boolean;
  empty: string;
  loading?: boolean;
};

/** Projects table shared by All projects and My projects. No "Open job" button (out of scope). */
export function ProjectsTable({ items, estimators, onAssign, busyId, showEstimator = true, empty, loading }: Props) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th>Number</th>
            <th>Project</th>
            <th>Stage</th>
            {showEstimator && <th>Estimator</th>}
            <th>Due</th>
            <th className="right">Value</th>
            <th className="right">Open items</th>
            <th>Next step</th>
          </tr>
        </thead>
        <tbody aria-busy={loading}>
          {items.length === 0 && (
            <tr>
              <td colSpan={showEstimator ? 8 : 7} className="empty">
                {loading ? 'Loading…' : empty}
              </td>
            </tr>
          )}
          {items.map((p) => (
            <tr key={p.id}>
              <td className="num">{p.number}</td>
              <td>
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {p.customer?.name ?? 'No customer'}
                </div>
              </td>
              <td>
                <StageTag stage={p.stage} />
              </td>
              {showEstimator && (
                <td>
                  {estimators && onAssign ? (
                    <AssignSelect
                      estimators={estimators}
                      value={p.estimator_id}
                      allowUnassign
                      disabled={busyId === p.id}
                      label={`Assign ${p.number}…`}
                      onChange={(id) => onAssign(p, id)}
                    />
                  ) : (
                    (p.estimator?.name ?? <span className="muted">Unassigned</span>)
                  )}
                </td>
              )}
              <td className={isOverdue(p.due_at, p.stage) ? 'overdue' : undefined}>{formatDue(p.due_at)}</td>
              <td className="right">{formatMoney(p.value, p.value_is_estimate)}</td>
              <td className="right">{p.open_items || '—'}</td>
              <td>{p.next_step ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
