import { StageTabs } from '../../app/ui';

/** The vendor's way through a project: overview, takeoff, estimate, then the quotation (latest version). */
export function ProjectTabs({ projectId, quotationId, takeoffDone, estimateDone }: { projectId: string; quotationId?: string | null; takeoffDone?: boolean; estimateDone?: boolean }) {
  const base = `/vendor/projects/${projectId}`;
  return (
    <StageTabs
      label="Project steps"
      tabs={[
        { to: base, label: 'Overview' },
        { to: `${base}/takeoff`, label: 'Takeoff', done: takeoffDone },
        { to: `${base}/estimate`, label: 'Estimate', done: estimateDone },
        ...(quotationId ? [{ to: `/vendor/proposals/${quotationId}`, label: 'Quotation' }] : []),
      ]}
    />
  );
}

/** 48 → 4′-0″ (plans give sizes in feet and inches). */
export function feetInches(inches: number | null | undefined) {
  if (inches == null || !(inches > 0)) return '';
  const ft = Math.floor(inches / 12);
  const rest = Math.round((inches - ft * 12) * 100) / 100;
  return `${ft}′-${rest}″`;
}
export function sizeOf(w: number | null | undefined, h: number | null | undefined) {
  const a = feetInches(w);
  const b = feetInches(h);
  return a && b ? `${a} × ${b}` : a || (b ? `${b} high` : '');
}
