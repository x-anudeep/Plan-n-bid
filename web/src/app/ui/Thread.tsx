import { useState } from 'react';
import type { ProfileRef, ProjectMessageWithAuthor } from '../../lib/api';
import { formatDate } from './format';

const personName = (p: ProfileRef | null) => p?.full_name || p?.company_name || 'Someone';

/** Messages on a project, oldest first; the viewer's own on the right, request changes dashed. */
export function Thread({ messages, me }: { messages: ProjectMessageWithAuthor[]; me: string }) {
  if (!messages.length) return null;
  return (
    <ul className="thread">
      {messages.map((m) => (
        <li key={m.id} className={m.kind === 'change' ? 'change' : m.author_id === me ? 'mine' : ''}>
          <div className="who">
            {m.author_id === me ? 'You' : personName(m.author)} · {formatDate(m.created_at)}
          </div>
          <div className="body">{m.body}</div>
        </li>
      ))}
    </ul>
  );
}

/** A message box; `onSend` resolves true when sent (the box then clears). */
export function Reply(props: { label: string; placeholder: string; button: string; disabled: boolean; onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  return (
    <div className="reply">
      <label className="field">
        <span>{props.label}</span>
        <textarea className="input" value={text} maxLength={4000} placeholder={props.placeholder} disabled={props.disabled} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="row-actions">
        <button type="button" className="btn primary" disabled={props.disabled || !text.trim()} onClick={() => void props.onSend(text).then((ok) => ok && setText(''))}>
          {props.button}
        </button>
      </div>
    </div>
  );
}
