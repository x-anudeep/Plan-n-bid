// Branded email layout (qBotica · PLAN N BID). Table-based with inline styles so it renders the same in Gmail, Outlook
// and Apple Mail; system fonts because most mail apps drop web fonts. Light theme only: dark-mode apps adapt it.
// The same markup is used for the Supabase Auth templates in supabase/templates/ (sign-in link, confirm, reset).

export const C = {
  paper: "#F3F1E8", card: "#FFFFFF", ink: "#282828", ink2: "#5F5E59", rule: "#DEDBD0",
  brand: "#173B31", orange: "#FF7805",
};
export const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Helvetica, Arial, sans-serif";

export type Layout = {
  /** Shown by mail apps next to the subject. */
  preheader: string;
  heading: string;
  /** Escaped HTML paragraphs. */
  paragraphs: string[];
  cta: string;
  url: string;
  /** Escaped HTML: a quote (message body, reason) shown in a box. */
  quote?: string;
  footer?: string;
};

export function renderHtml(l: Layout): string {
  const p = (html: string) => `<p style="margin:0 0 14px;font:400 16px/1.55 ${FONT};color:${C.ink};">${html}</p>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${l.heading}</title></head>
<body style="margin:0;padding:0;background:${C.paper};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${l.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
    <tr><td style="padding:0 4px 18px;">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:14px;height:14px;background:${C.orange};border-radius:2px;font-size:0;line-height:0;">&nbsp;</td>
        <td style="padding-left:8px;font:700 15px ${FONT};color:${C.ink};">qBotica</td>
        <td style="padding:0 10px;font:400 15px ${FONT};color:${C.rule};">|</td>
        <td style="font:800 15px ${FONT};letter-spacing:.02em;color:${C.ink};">PLAN N BID</td>
      </tr></table>
    </td></tr>
    <tr><td style="background:${C.card};border:1px solid ${C.rule};border-top:4px solid ${C.orange};border-radius:4px;padding:32px 32px 28px;">
      <h1 style="margin:0 0 16px;font:700 24px/1.25 ${FONT};letter-spacing:-.01em;color:${C.ink};">${l.heading}</h1>
      ${l.paragraphs.map(p).join("\n      ")}
      ${l.quote ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;"><tr>
        <td style="border-left:3px solid ${C.orange};background:${C.paper};padding:12px 16px;font:400 15px/1.55 ${FONT};color:${C.ink};white-space:pre-wrap;">${l.quote}</td>
      </tr></table>` : ""}
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px;"><tr>
        <td style="background:${C.brand};border-radius:3px;">
          <a href="${l.url}" style="display:inline-block;padding:13px 24px;font:600 15px ${FONT};color:#FFFFFF;text-decoration:none;">${l.cta}</a>
        </td>
      </tr></table>
      <p style="margin:0;font:400 13px/1.5 ${FONT};color:${C.ink2};">Button not working? Copy this link into your browser:<br>
        <a href="${l.url}" style="color:${C.brand};word-break:break-all;">${l.url}</a></p>
    </td></tr>
    <tr><td style="padding:18px 4px 0;font:400 12px/1.5 ${FONT};color:${C.ink2};">
      ${l.footer ?? "You’re getting this because you have an account on PLAN N BID."}<br>
      PLAN N BID by qBotica · quotations, bids and jobs for windows, doors, stairs and glass.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

const unescape = (s: string) =>
  s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

/** Plain-text part (some mail apps and spam filters prefer it). */
export function renderText(l: Layout): string {
  return [
    "PLAN N BID by qBotica", "",
    unescape(l.heading), "",
    ...l.paragraphs.map((x) => unescape(x) + "\n"),
    ...(l.quote ? [`> ${unescape(l.quote).replace(/\n/g, "\n> ")}`, ""] : []),
    `${unescape(l.cta)}: ${l.url}`, "",
    unescape(l.footer ?? "You’re getting this because you have an account on PLAN N BID."),
  ].join("\n");
}
