// Sends queued emails from public.email_outbox via Resend.
// Trigger it with a Database Webhook (INSERT on email_outbox) and/or a pg_cron schedule for retries.
// Secrets: RESEND_API_KEY, EMAIL_FROM ("PLAN N BID <noreply@yourdomain.com>"), APP_URL (the live site), WEBHOOK_SECRET
// Layout: layout.ts (also used for supabase/templates/*.html, the sign-in emails).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { LIVE_URL, render } from "./templates.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
// Links in emails point here: the APP_URL secret, else the live site (never localhost).
const APP_URL = Deno.env.get("APP_URL") || LIVE_URL;
const FROM = Deno.env.get("EMAIL_FROM") ?? "PLAN N BID <onboarding@resend.dev>";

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
    try {
      const { subject, html, text } = render(row.template, row.payload ?? {}, APP_URL);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: FROM, to: row.to_email, subject, html, text,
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
