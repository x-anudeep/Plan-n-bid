// Sends queued emails from public.email_outbox via Resend.
// Trigger it with a Database Webhook (INSERT on email_outbox) and/or a pg_cron schedule for retries.
// Secrets: RESEND_API_KEY, EMAIL_FROM ("Plan-n-Bid <noreply@yourdomain.com>"), APP_URL, WEBHOOK_SECRET
import { createClient } from "jsr:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_URL = Deno.env.get("APP_URL") ?? "http://localhost:5173";
const FROM = Deno.env.get("EMAIL_FROM") ?? "Plan-n-Bid <onboarding@resend.dev>";

type P = Record<string, unknown>;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const note = (p: P) => (p.note ? ` Their note: “${esc(p.note)}”` : "");
const ROLE: Record<string, string> = { admin: "an admin", pm: "a PM / estimator", purchasing: "purchasing", drafter: "a drafter" };
const money = (p: P) => (p.amount != null ? `${esc(p.currency ?? "USD")} ${Number(p.amount).toLocaleString()}` : "");

// Emails carry links, not documents. Keep amounts out if you prefer clients to sign in to see prices.
const templates: Record<string, (p: P) => { subject: string; body: string; link: string }> = {
  user_awaiting_approval: (p) => ({ subject: `New ${esc(p.role)} waiting for approval`,
    body: `${esc(p.name || p.email)} finished onboarding as a ${esc(p.role)}.`, link: "/admin/users" }),
  account_approved: () => ({ subject: "Your Plan-n-Bid account is approved",
    body: "You can now use all the features for your account type.", link: "/" }),
  project_submitted: (p) => ({ subject: `New ${esc(p.type)} project: ${esc(p.title)}`,
    body: "A client submitted a new project for proposals.", link: `/projects/${p.project_id}` }),
  proposal_received: (p) => ({ subject: `New proposal for ${esc(p.title)}`,
    body: `You received proposal v${esc(p.version)} ${money(p)}.`, link: `/projects/${p.project_id}` }),
  proposal_accepted: (p) => ({ subject: `Proposal accepted: ${esc(p.title)}`,
    body: `The client accepted proposal v${esc(p.version)}.${p.reference ? ` Their reference: ${esc(p.reference)}.` : ""}`,
    link: `/projects/${p.project_id}` }),
  proposal_rejected: (p) => ({ subject: `Proposal declined: ${esc(p.title)}`,
    body: `The client declined proposal v${esc(p.version)}.${note(p)}`, link: `/projects/${p.project_id}` }),
  revision_requested: (p) => ({ subject: `Revision requested: ${esc(p.title)}`,
    body: `The client asked for a new version of proposal v${esc(p.version)}.${note(p)}`, link: `/projects/${p.project_id}` }),
  proposal_withdrawn: (p) => ({ subject: `Proposal withdrawn: ${esc(p.title)}`,
    body: `The vendor withdrew proposal v${esc(p.version)}.`, link: `/projects/${p.project_id}` }),
  project_closed: (p) => ({ subject: `Project closed: ${esc(p.title)}`,
    body: "The client closed this project. It no longer takes proposals.", link: `/projects/${p.project_id}` }),
  account_suspended: () => ({ subject: "Your Plan-n-Bid account is suspended",
    body: "An admin suspended your account. Contact them if you think this is a mistake.", link: "/" }),
  extraction_done: (p) => ({ subject: `Plan read: ${esc(p.name)}`,
    body: `We finished reading ${esc(p.name)} for ${esc(p.title)} and found ${esc(p.items)} item(s).`,
    link: `/projects/${p.project_id}` }),
  bid_request_invited: (p) => ({ subject: `Bid request: ${esc(p.title)}`,
    body: `You were invited to bid${p.due_date ? ` (due ${esc(p.due_date)})` : ""}.`, link: `/bids/${p.bid_request_id}` }),
  bid_received: (p) => ({ subject: `New bid on ${esc(p.title)}`,
    body: `A supplier submitted bid v${esc(p.version)} ${money(p)}.`, link: `/bids/${p.bid_request_id}` }),
  bid_awarded: (p) => ({ subject: `Your bid was selected: ${esc(p.title)}`,
    body: "The vendor selected your bid.", link: `/bids/${p.bid_request_id}` }),
  bid_rejected: (p) => ({ subject: `Bid not selected: ${esc(p.title)}`,
    body: "The vendor chose another bid for this request. Thank you for bidding.", link: `/bids/${p.bid_request_id}` }),
  bid_request_closed: (p) => ({ subject: `Bid request closed: ${esc(p.title)}`,
    body: "The vendor closed this bid request. It no longer takes bids.", link: `/bids/${p.bid_request_id}` }),
  request_accepted: (p) => ({ subject: `${esc(p.vendor)} is pricing ${esc(p.title)}`,
    body: `${esc(p.vendor)} accepted your request.${p.estimator ? ` ${esc(p.estimator)} is your estimator.` : ""}`
      + `${p.expected_by ? ` Your quotation is expected by ${esc(p.expected_by)}.` : ""}`, link: `/projects/${p.project_id}` }),
  request_declined: (p) => ({ subject: `${esc(p.vendor)} can't take on ${esc(p.title)}`,
    body: `${esc(p.vendor)} reviewed your request and can't take it on.${p.reason ? ` Their reason: “${esc(p.reason)}”` : ""}`,
    link: `/projects/${p.project_id}` }),
  estimator_assigned: (p) => ({ subject: `You're estimating ${esc(p.title)}`,
    body: `Your team took on this request and named you the estimator.${p.expected_by ? ` The quotation is expected by ${esc(p.expected_by)}.` : ""}`,
    link: `/projects/${p.project_id}` }),
  project_message: (p) => ({ subject: `${p.to_vendor ? "Message" : "Question"} from ${esc(p.from)}: ${esc(p.title)}`,
    body: `“${esc(p.body)}” Reply on the project page.`, link: `/projects/${p.project_id}` }),
  request_updated: (p) => ({ subject: `Request changed: ${esc(p.title)}`,
    body: `The customer changed their request. ${esc(p.changes)}`, link: `/projects/${p.project_id}` }),
  team_invite: (p) => ({ subject: `${esc(p.by)} invited you to ${esc(p.org)} on Plan-n-Bid`,
    body: `You're invited to join ${esc(p.org)} as ${esc(ROLE[String(p.role)] ?? p.role)}. The link works for 7 days.`,
    link: `/join?email=${encodeURIComponent(String(p.email ?? ""))}` }),
  team_invite_accepted: (p) => ({ subject: `${esc(p.email)} joined your team`,
    body: `${esc(p.email)} accepted your invite and joined as ${esc(ROLE[String(p.role)] ?? p.role)}.`, link: "/vendor/team" }),
};

// The admin email page calls this from the browser ("Retry failed"), so answer CORS.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/** Deployed with --no-verify-jwt, so check the caller here: the webhook secret, or a signed-in approved admin. */
async function authorized(req: Request): Promise<boolean> {
  const secret = Deno.env.get("WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-webhook-secret") === secret) return true;
  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return false;
  const { data: me } = await admin.from("profiles").select("role, status").eq("id", user.id).maybeSingle();
  return me?.role === "admin" && me?.status === "approved";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (!(await authorized(req))) return new Response("forbidden", { status: 403, headers: CORS });

  const { data: batch, error } = await admin.rpc("claim_emails", { p_limit: 20 });
  if (error) return new Response(error.message, { status: 500, headers: CORS });

  let sent = 0;
  for (const row of batch ?? []) {
    const t = templates[row.template];
    try {
      if (!t) throw new Error(`unknown template ${row.template}`);
      const { subject, body, link } = t(row.payload);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: FROM, to: row.to_email, subject,
          html: `<p>${body}</p><p><a href="${APP_URL}${link}">Open Plan-n-Bid</a></p>`,
        }),
      });
      if (!res.ok) throw new Error(`resend ${res.status}: ${await res.text()}`);
      await admin.from("email_outbox").update({ status: "sent", sent_at: new Date().toISOString(), last_error: null }).eq("id", row.id);
      sent++;
    } catch (e) {
      await admin.from("email_outbox").update({ status: "failed", last_error: String(e).slice(0, 500) }).eq("id", row.id);
    }
  }
  return Response.json({ claimed: batch?.length ?? 0, sent }, { headers: CORS });
});
