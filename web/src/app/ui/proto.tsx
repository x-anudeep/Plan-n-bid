import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import './proto.css';

/** Pill tones from the prototypes: ok ✓, sel ■, attn !, ai ●, rev (dashed), n ○, bad. */
export type Tone = 'ok' | 'sel' | 'attn' | 'ai' | 'rev' | 'n' | 'bad';
const ICON: Record<Tone, string> = { ok: '✓', sel: '■', attn: '!', ai: '●', rev: '!', n: '○', bad: '×' };

export function Pill({ tone, icon, children }: { tone: Tone; icon?: string; children: ReactNode }) {
  return (
    <span className={`pill st-${tone}`}>
      <i aria-hidden>{icon ?? ICON[tone]}</i>
      {children}
    </span>
  );
}

/** "Step 1 ✓ Upload plan · Step 2 Review & send". `current` is the index of the step on screen. */
export function Steps({ names, current, label = 'Steps' }: { names: string[]; current: number; label?: string }) {
  return (
    <ol className="steps" aria-label={label}>
      {names.map((n, i) => (
        <li key={n} className={`step${i === current ? ' now' : i < current ? ' done' : ''}`} aria-current={i === current ? 'step' : undefined}>
          <span className="k">
            Step {i + 1}
            {i < current ? ' ✓' : ''}
          </span>
          <b>{n}</b>
        </li>
      ))}
    </ol>
  );
}

/** Mono section header with an optional right-hand note. */
export function Sheet({ children, right, strong }: { children: ReactNode; right?: ReactNode; strong?: boolean }) {
  return (
    <div className={`sheet${strong ? ' strong' : ''}`}>
      <span>{children}</span>
      {right != null && <span>{right}</span>}
    </div>
  );
}

export function Stats({ items, label = 'Summary' }: { items: [ReactNode, string][]; label?: string }) {
  return (
    <section className="stats" aria-label={label}>
      {items.map(([value, text]) => (
        <div key={text} className="stat">
          <b>{value}</b>
          <span>{text}</span>
        </div>
      ))}
    </section>
  );
}

/** Sticky bottom bar: a status line, then the page's actions. */
export function Bar({ text, children }: { text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="bar">
      <span className="bar__text">{text}</span>
      {children}
    </div>
  );
}

/** "You: check the rates, set the margin…" (the prototypes' AI strip; the AI part is Later). */
export function YouDo({ children }: { children: ReactNode }) {
  return (
    <p className="youdo">
      <b>You:</b>
      <span>{children}</span>
    </p>
  );
}

export type StageTab = { to: string; label: string; done?: boolean; end?: boolean };
export function StageTabs({ tabs, label = 'Stages' }: { tabs: StageTab[]; label?: string }) {
  return (
    <ul className="stagetabs" aria-label={label}>
      {tabs.map((t) => (
        <li key={t.to}>
          <NavLink to={t.to} end={t.end ?? true} className={({ isActive }) => (isActive ? 'active' : t.done ? 'done' : undefined)}>
            {t.done && <span className="k">✓</span>}
            {t.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

export type EventState = 'done' | 'now' | 'todo';
const MARK: Record<EventState, [string, string]> = { done: ['✓', 'Done'], now: ['●', 'In progress'], todo: ['○', 'Expected'] };
export function Events({ items, label = 'Progress' }: { items: { what: ReactNode; when?: ReactNode; state: EventState }[]; label?: string }) {
  return (
    <div className="events" aria-label={label}>
      {items.map((e, i) => (
        <div key={i} className={`event ${e.state}`}>
          <span className="m" aria-label={MARK[e.state][1]}>
            {MARK[e.state][0]}
          </span>
          <div>
            <div style={{ fontWeight: 600 }}>{e.what}</div>
            {e.when && <div className="small muted">{e.when}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}
