import { useCallback, useEffect, useState } from 'react';

type Mail = { to: string; subject: string; text: string; at: string };

/** Turns URLs in an email body into links that open in this window. */
function Body({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/\S+)/g);
  return (
    <p style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0', fontSize: 13 }}>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} style={{ wordBreak: 'break-all' }}>
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </p>
  );
}

/**
 * Desktop app only (built with VITE_MAILBOX=1): there is no mail server, so the emails
 * this computer "sent" — sign-in links, invite links, 6-digit codes — show up here.
 */
export function Mailbox() {
  const [open, setOpen] = useState(false);
  const [mails, setMails] = useState<Mail[]>([]);
  const [seen, setSeen] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/dev/mailbox');
      if (r.ok) setMails((await r.json()) as Mail[]);
    } catch {
      /* server starting */
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 2000);
    return () => clearInterval(id);
  }, [load]);

  const unread = Math.max(0, mails.length - seen);
  return (
    <div style={{ position: 'fixed', right: 18, bottom: 18, zIndex: 1000, fontFamily: 'var(--sans)' }}>
      {open && (
        <section
          aria-label="Mailbox"
          style={{
            width: 420,
            maxHeight: '70vh',
            overflow: 'auto',
            marginBottom: 10,
            background: 'var(--card)',
            color: 'var(--ink)',
            border: '1px solid var(--rule-2)',
            borderRadius: 6,
            padding: 14,
            boxShadow: '0 12px 32px rgba(0,0,0,.35)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <b>Mailbox</b>
            <span className="muted" style={{ fontSize: 12 }}>
              Emails from this app (no real email is sent)
            </span>
          </div>
          {mails.length === 0 && (
            <p className="muted" style={{ fontSize: 13 }}>
              Nothing yet. Ask for a sign-in link or a code and it shows up here.
            </p>
          )}
          {mails.map((m, i) => (
            <article key={`${m.at}-${i}`} style={{ borderTop: '1px solid var(--rule)', paddingTop: 10, marginTop: 10 }}>
              <div style={{ fontSize: 13 }}>
                <b>{m.subject}</b>
                <div className="muted" style={{ fontSize: 12 }}>
                  to {m.to} · {new Date(m.at).toLocaleTimeString()}
                </div>
              </div>
              <Body text={m.text} />
            </article>
          ))}
        </section>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btn primary"
          aria-expanded={open}
          onClick={() => {
            setOpen((o) => !o);
            setSeen(mails.length);
          }}
        >
          ✉ Mailbox{unread > 0 && !open ? ` (${unread} new)` : ''}
        </button>
      </div>
    </div>
  );
}
