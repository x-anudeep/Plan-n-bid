import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isApiError } from '../../app/api/errors';
import { ErrorBanner, PageHeader, errorMessage } from '../projects/ui';
import { onboardingApi, type AnswerMap, type Answers, type OnboardingState, type QuestionKey } from './api';
import { DEFAULTS, QUESTION_FIELDS } from './QuestionFields';
import { Review } from './Review';
import './onboarding.css';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
const REVIEW = 'review';

/**
 * Onboarding wizard: one step per question group, progress bar, back/next,
 * autosave (debounced, and on leaving a step), resumes at the first unanswered question.
 */
export default function OnboardingPage() {
  const [state, setState] = useState<OnboardingState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<Answers>({});
  const [saved, setSaved] = useState<Answers>({});
  const [step, setStep] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<QuestionKey, Record<string, string>>>>({});
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const dirty = useRef(new Set<QuestionKey>());
  const timers = useRef(new Map<QuestionKey, ReturnType<typeof setTimeout>>());

  const load = useCallback(async () => {
    try {
      const s = await onboardingApi.get();
      setState(s);
      const answers = Object.fromEntries(s.questions.filter((q) => q.answer != null).map((q) => [q.key, q.answer])) as Answers;
      setSaved(answers);
      setValues(answers);
      setStep((cur) => cur ?? (s.next_key ? s.questions.find((q) => q.key === s.next_key)!.group : REVIEW));
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, [load]);

  const value = <K extends QuestionKey>(k: K): AnswerMap[K] => (values[k] ?? DEFAULTS[k]) as AnswerMap[K];

  const save = useCallback(
    async (key: QuestionKey, answer: unknown): Promise<boolean> => {
      clearTimeout(timers.current.get(key));
      setSaveState('saving');
      try {
        const res = await onboardingApi.save(key, answer as never);
        dirty.current.delete(key);
        setSaved((s) => ({ ...s, [key]: res.answer }));
        setErrors((e) => ({ ...e, [key]: {} }));
        setSaveState('saved');
        return true;
      } catch (e) {
        if (isApiError(e) && e.field?.startsWith('answer')) {
          const path = e.field.replace(/^answer\.?/, '') || '_';
          setErrors((er) => ({ ...er, [key]: { [path]: e.message } }));
        } else {
          setErrors((er) => ({ ...er, [key]: { _: errorMessage(e) } }));
        }
        setSaveState('error');
        return false;
      }
    },
    [],
  );

  function change<K extends QuestionKey>(key: K, v: AnswerMap[K]) {
    setValues((s) => ({ ...s, [key]: v }));
    dirty.current.add(key);
    clearTimeout(timers.current.get(key));
    timers.current.set(
      key,
      setTimeout(() => void save(key, v), 800),
    );
  }

  const groups = state?.groups ?? [];
  const idx = groups.findIndex((g) => g.key === step);
  const group = groups[idx];

  /** Save every question in the current step (answered or showing defaults) before moving. */
  async function leave(to: string) {
    if (group) {
      const results = await Promise.all(
        group.question_keys.filter((k) => dirty.current.has(k) || !(k in saved)).map((k) => save(k, value(k))),
      );
      if (results.includes(false) && to !== groups[idx - 1]?.key) return;
    }
    setStep(to);
    window.scrollTo?.(0, 0);
  }

  const answeredCount = useMemo(() => state?.questions.filter((q) => q.key in saved).length ?? 0, [state, saved]);
  const total = state?.questions.length ?? 13;

  if (loadError) return <ErrorBanner error={loadError} onRetry={() => void load()} />;
  if (!state || !step) return <p className="muted">Loading…</p>;

  const peopleNames = (value('people').people ?? []).map((p) => p.name).filter(Boolean);

  return (
    <div className="onboarding">
      <PageHeader
        title={state.status === 'applied' ? 'Update your company setup' : 'Set up your company'}
        sub="A few questions about how you work. We use the answers to set up roles, logins and settings."
      />

      <div className="ob-progress" aria-label="Progress">
        <div
          className="ob-progress__bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={answeredCount}
          aria-label={`${answeredCount} of ${total} answered`}
        >
          <div className="ob-progress__fill" style={{ width: `${(answeredCount / total) * 100}%` }} />
        </div>
        <ol className="ob-steps">
          {groups.map((g, i) => {
            const done = g.question_keys.every((k) => k in saved);
            return (
              <li key={g.key}>
                <button
                  type="button"
                  className={g.key === step ? 'current' : done ? 'done' : undefined}
                  aria-current={g.key === step ? 'step' : undefined}
                  onClick={() => void leave(g.key)}
                >
                  <span className="n">{i + 1}</span> {g.label}
                </button>
              </li>
            );
          })}
          <li>
            <button type="button" className={step === REVIEW ? 'current' : undefined} aria-current={step === REVIEW ? 'step' : undefined} onClick={() => void leave(REVIEW)}>
              Review
            </button>
          </li>
        </ol>
      </div>

      {step === REVIEW ? (
        <Review
          groups={groups}
          onEdit={(g) => setStep(g)}
          onBack={() => setStep(groups[groups.length - 1]!.key)}
        />
      ) : group ? (
        <section className="ob-step" aria-labelledby="ob-step-title">
          <h2 id="ob-step-title" className="vh">
            {group.label}
          </h2>
          {group.question_keys.map((k) => {
            const q = state.questions.find((x) => x.key === k)!;
            const Field = QUESTION_FIELDS[k] as (p: {
              value: unknown;
              onChange: (v: unknown) => void;
              errors: Record<string, string>;
              context: { peopleNames: string[] };
            }) => React.ReactNode;
            return (
              <fieldset key={k} className="form-section ob-question">
                <legend className="ob-question__title">
                  {q.title}
                  {q.optional && <span className="tag">Optional</span>}
                </legend>
                <p className="muted ob-question__help">{q.help}</p>
                <Field value={value(k)} onChange={(v) => change(k, v as never)} errors={errors[k] ?? {}} context={{ peopleNames }} />
                {errors[k]?._ && <p className="error-text">{errors[k]!._}</p>}
              </fieldset>
            );
          })}

          <div className="form-actions ob-nav">
            <button type="button" className="btn" disabled={idx === 0} onClick={() => void leave(groups[idx - 1]!.key)}>
              Back
            </button>
            <button type="button" className="btn primary" onClick={() => void leave(groups[idx + 1]?.key ?? REVIEW)}>
              {idx === groups.length - 1 ? 'Review setup' : 'Next'}
            </button>
            <span className="muted ob-saved" role="status">
              {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'All answers saved' : saveState === 'error' ? 'Fix the highlighted answer' : ''}
            </span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
