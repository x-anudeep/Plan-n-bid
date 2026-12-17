// Email texts (subject, heading, paragraphs, button) per outbox template, rendered with layout.ts.
// Pure: no Deno APIs, so scripts can render previews.
// @ts-ignore: Deno needs the .ts extension; the web tests import this file and their TypeScript settings reject it.
import { renderHtml, renderText } from "./layout.ts";

export const LIVE_URL = "https://plan-n-bid.anudeep-cherukupalli.workers.dev";

type P = Record<string, unknown>;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const b = (v: unknown) => `<strong>${esc(v)}</strong>`;
const ROLE: Record<string, string> = { admin: "an admin", pm: "a PM / estimator", purchasing: "purchasing", drafter: "a drafter" };
const money = (p: P) => (p.amount != null ? `${String(p.currency ?? "USD")} ${Number(p.amount).toLocaleString("en-US")}` : "");
const day = (v: unknown) => {
  const d = new Date(`${String(v).slice(0, 10)}T12:00:00Z`);
  return isNaN(d.getTime()) ? esc(v) : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
};
const project = (p: P) => `/projects/${p.project_id}`;
const bid = (p: P) => `/bids/${p.bid_request_id}`;

type Email = {
  subject: string;   // plain text
  heading: string;   // escaped HTML
  body: string[];    // escaped HTML paragraphs
  quote?: unknown;   // raw text, escaped when rendered
  cta: string;
  link: string;
};

// Emails carry links, not documents: people sign in to see plans and prices.
const templates: Record<string, (p: P) => Email> = {
  user_awaiting_approval: (p) => ({ subject: `New ${p.role} waiting for approval`,
    heading: `A new ${esc(p.role)} is waiting for you`,
    body: [`${b(p.name || p.email)} finished signing up as a ${esc(p.role)}. Approve them so they can start working.`],
    cta: "Review the account", link: "/admin/users" }),
  account_approved: () => ({ subject: "Your PLAN N BID account is approved",
    heading: "You’re approved",
    body: ["An admin approved your account. Everything for your account type is open to you now."],
    cta: "Open PLAN N BID", link: "/" }),
  account_suspended: () => ({ subject: "Your PLAN N BID account is suspended",
    heading: "Your account is suspended",
    body: ["An admin suspended your account. Contact them if you think this is a mistake."],
    cta: "Open PLAN N BID", link: "/" }),

  project_submitted: (p) => ({ subject: `New ${p.type} request: ${p.title}`,
    heading: `New request: ${esc(p.title)}`,
    body: [`A customer sent plans for a ${esc(p.type)} project. Take it on and name an estimator, or decline it.`],
    cta: "Review the request", link: project(p) }),
  request_accepted: (p) => ({ subject: `${p.vendor} is pricing ${p.title}`,
    heading: `${esc(p.vendor)} is pricing your project`,
    body: [
      `${b(p.vendor)} accepted your request for ${b(p.title)}.${p.estimator ? ` ${b(p.estimator)} is your estimator.` : ""}`,
      p.expected_by ? `Your quotation is expected by ${b(day(p.expected_by))}.` : "You’ll get an email when your quotation is ready.",
    ],
    cta: "Open your project", link: project(p) }),
  request_declined: (p) => ({ subject: `${p.vendor} can’t take on ${p.title}`,
    heading: `${esc(p.vendor)} can’t take this one on`,
    body: [`${b(p.vendor)} reviewed ${b(p.title)} and can’t take it on.${p.reason ? " Their reason:" : ""}`],
    quote: p.reason || undefined,
    cta: "Open your project", link: project(p) }),
  estimator_assigned: (p) => ({ subject: `You’re estimating ${p.title}`,
    heading: `You’re the estimator on ${esc(p.title)}`,
    body: [`Your team took on this request and named you the estimator.${p.expected_by ? ` The quotation is expected by ${b(day(p.expected_by))}.` : ""}`],
    cta: "Open the project", link: project(p) }),
  project_message: (p) => ({ subject: `${p.to_vendor ? "Message" : "Question"} from ${p.from}: ${p.title}`,
    heading: p.to_vendor ? `New message on ${esc(p.title)}` : `A question about ${esc(p.title)}`,
    body: [`${b(p.from)} wrote:`], quote: p.body,
    cta: p.to_vendor ? "Reply" : "Answer the question", link: project(p) }),
  request_updated: (p) => ({ subject: `Request changed: ${p.title}`,
    heading: `The customer changed ${esc(p.title)}`,
    body: ["Here’s what changed:"], quote: p.changes,
    cta: "Open the project", link: project(p) }),
  project_closed: (p) => ({ subject: `Request withdrawn: ${p.title}`,
    heading: `${esc(p.title)} was withdrawn`,
    body: ["The customer withdrew this request. It no longer takes quotations, and open quotations were withdrawn."],
    cta: "Open the project", link: project(p) }),

  proposal_received: (p) => ({ subject: `Your quotation for ${p.title} is ready`,
    heading: "Your quotation is ready",
    body: [`You received quotation ${b(`v${p.version}`)} for ${b(p.title)}${money(p) ? ` (${esc(money(p))})` : ""}.`,
      "Review it, then accept, ask for a revision, or decline."],
    cta: "Review the quotation", link: project(p) }),
  proposal_accepted: (p) => ({ subject: `Quotation accepted: ${p.title}`,
    heading: "Your quotation was accepted",
    body: [`The customer accepted quotation ${b(`v${p.version}`)} for ${b(p.title)}.`
      + `${p.reference ? ` Their reference: ${b(p.reference)}.` : ""}`],
    cta: "Open the project", link: project(p) }),
  proposal_rejected: (p) => ({ subject: `Quotation declined: ${p.title}`,
    heading: "Your quotation was declined",
    body: [`The customer declined quotation ${b(`v${p.version}`)} for ${b(p.title)}.${p.note ? " Their note:" : ""}`],
    quote: p.note || undefined,
    cta: "Open the project", link: project(p) }),
  revision_requested: (p) => ({ subject: `Revision requested: ${p.title}`,
    heading: "The customer asked for a revision",
    body: [`The customer wants a new version of quotation ${b(`v${p.version}`)} for ${b(p.title)}.${p.note ? " What should change:" : ""}`],
    quote: p.note || undefined,
    cta: "Start the next version", link: project(p) }),
  proposal_withdrawn: (p) => ({ subject: `Quotation withdrawn: ${p.title}`,
    heading: "A quotation was withdrawn",
    body: [`The vendor withdrew quotation ${b(`v${p.version}`)} for ${b(p.title)}.`],
    cta: "Open your project", link: project(p) }),
  extraction_done: (p) => ({ subject: `Plan read: ${p.name}`,
    heading: `We read ${esc(p.name)}`,
    body: [`We finished reading ${b(p.name)} for ${b(p.title)} and found ${esc(p.items)} item(s).`,
      ...(p.for_vendor ? ["Add them to your takeoff, then check the ones marked for review against the plan."] : [])],
    cta: p.for_vendor ? "Open the takeoff" : "Open the project", link: p.for_vendor ? `/vendor/projects/${p.project_id}/takeoff` : project(p) }),

  bid_request_invited: (p) => ({ subject: `Bid request: ${p.title}`,
    heading: "You’re invited to bid",
    body: [`A vendor asked you to price ${b(p.title)}.${p.due_date ? ` Bids are due ${b(day(p.due_date))}.` : ""}`],
    cta: "See the items and bid", link: bid(p) }),
  bid_received: (p) => ({ subject: `New bid on ${p.title}`,
    heading: `New bid on ${esc(p.title)}`,
    body: [`A supplier sent bid ${b(`v${p.version}`)}${money(p) ? ` for ${b(money(p))}` : ""}.`],
    cta: "Compare bids", link: bid(p) }),
  bid_awarded: (p) => ({ subject: `Your bid was selected: ${p.title}`,
    heading: "Your bid was selected",
    body: [`The vendor selected your bid for ${b(p.title)}. They’ll be in touch about the order.`],
    cta: "Open the bid", link: bid(p) }),
  bid_rejected: (p) => ({ subject: `Bid not selected: ${p.title}`,
    heading: "Your bid wasn’t selected this time",
    body: [`The vendor chose another bid for ${b(p.title)}. Thank you for bidding.`],
    cta: "Open the bid", link: bid(p) }),
  bid_request_closed: (p) => ({ subject: `Bid request closed: ${p.title}`,
    heading: "A bid request was closed",
    body: [`The vendor closed ${b(p.title)}. It no longer takes bids.`],
    cta: "Open the bid", link: bid(p) }),

  customer_invite: (p) => ({ subject: `${p.org_name} invited you to request a quotation`,
    heading: `${esc(p.org_name)} would like to quote your project`,
    body: [`${b(p.from)} at ${b(p.org_name)} invited you${p.name ? `, ${esc(p.name)},` : ""} to send your plans for a quotation on PLAN N BID.`,
      p.existing ? "Sign in with this email address to accept, then send your request." : "Create your account with this email address (it takes a minute), then upload your plans. An admin approves new accounts before the request is sent.",
      "The link works for 30 days."],
    quote: p.message || undefined,
    cta: p.existing ? "Accept the invite" : "Create my account", link: `/customer-invite/${p.invite_id}` }),
  customer_joined: (p) => ({ subject: `${p.name || p.email} accepted your invite`,
    heading: "Your customer is in",
    body: [`${b(p.name || p.email)} accepted your invite. Their requests come to your company.`
      + (p.pending ? " They can send one once a PLAN N BID admin approves their account." : "")],
    cta: "See your customers", link: "/vendor/customers" }),
  team_invite: (p) => ({ subject: `${p.by} invited you to ${p.org} on PLAN N BID`,
    heading: `Join ${esc(p.org)} on PLAN N BID`,
    body: [`${b(p.by)} invited you to join ${b(p.org)} as ${esc(ROLE[String(p.role)] ?? p.role)}.`,
      "Sign up with this email address to join. An admin approves new accounts, then you’re in. The invite works for 7 days."],
    cta: "Accept the invite", link: `/join?email=${encodeURIComponent(String(p.email ?? ""))}` }),
  team_invite_accepted: (p) => ({ subject: `${p.email} joined your team`,
    heading: "Someone joined your team",
    body: [`${b(p.email)} accepted your invite and joined as ${esc(ROLE[String(p.role)] ?? p.role)}.`
      + (p.pending ? " They can start once a PLAN N BID admin approves their account." : "")],
    cta: "Open your team", link: "/vendor/team" }),
};

/** Renders one outbox row (exported for the preview script). */
export function render(template: string, payload: P, appUrl: string = LIVE_URL) {
  const t = templates[template];
  if (!t) throw new Error(`unknown template ${template}`);
  const e = t(payload);
  const layout = {
    preheader: e.body.map((x) => x.replace(/<[^>]+>/g, "")).join(" ").slice(0, 140),
    heading: e.heading, paragraphs: e.body, quote: e.quote ? esc(e.quote) : undefined,
    cta: esc(e.cta), url: `${appUrl.replace(/\/+$/, "")}${e.link}`,
  };
  return { subject: e.subject.replace(/\s+/g, " ").trim().slice(0, 200), html: renderHtml(layout), text: renderText(layout) };
}
