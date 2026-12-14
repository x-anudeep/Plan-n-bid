import type { ReactNode } from 'react';

type Props = {
  title: string;
  /** The build phase that replaces this page (see PLAN.md). */
  phase?: number;
  note?: string;
  children?: ReactNode;
};

/** Temporary page until the real screen lands. */
export function Placeholder({ title, phase, note, children }: Props) {
  return (
    <section className="card" aria-labelledby="ph-title">
      {phase && <p className="tag">Coming in phase {phase}</p>}
      <h1 id="ph-title" className="disp" style={{ fontSize: 32, margin: '12px 0 8px' }}>
        {title}
      </h1>
      {note && <p className="muted">{note}</p>}
      {children}
    </section>
  );
}
