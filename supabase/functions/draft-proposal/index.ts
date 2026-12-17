// POST /draft-proposal  { proposal_id }  -> { cover_letter, highlights[], scope }
// Claude drafts the customer-facing words of a quotation: a short letter, why this company fits this project, and the scope.
// It never changes prices or lines, and writes nothing: the estimator reviews the draft in the editor, then sends.
// Reads with the caller's JWT, so RLS decides what it may see (only the caller's company's draft).
// Secrets: ANTHROPIC_API_KEY (optional DRAFT_MODEL, default claude-sonnet-5-5).
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: cors });

const PROMPT = `You write quotations for a windows, doors and glass contractor. Using only the facts below, write the words
the customer reads with the price. Be warm, specific to this project, and brief; plain language, no hype, no exclamation marks.
Never invent facts, numbers, certifications, past projects or promises that are not in the facts. Never change or restate
prices other than the total given. Respond with JSON only, in this shape:
{"cover_letter":"3 short paragraphs addressed to the customer, signed by the company",
 "highlights":["3 to 5 reasons this company fits this project, each one sentence, drawn from the company facts and the project"],
 "scope":"one paragraph: what this quotation covers, from the line items and the requested scope"}`;

type Line = { description: string; quantity: number; unit: string; unit_price: number };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail(405, "method not allowed");
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return fail(503, "AI writing isn't switched on yet. Write the letter yourself for now.");

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { proposal_id } = await req.json().catch(() => ({}));
  if (typeof proposal_id !== "string") return fail(422, "proposal_id is required");

  const { data: p } = await db.from("proposals")
    .select("id, status, amount, currency, valid_until, data, org_id, project:projects(title, type, address, description, scope, due_date, client_id), org:orgs(name, city, profile)")
    .eq("id", proposal_id).maybeSingle();
  if (!p) return fail(404, "quotation not found");
  if (p.status !== "draft") return fail(422, "Only drafts can be rewritten. Start a new version first.");
  // deno-lint-ignore no-explicit-any
  const project = p.project as any, org = p.org as any;
  const { data: client } = project?.client_id
    ? await db.from("profiles").select("full_name, company_name").eq("id", project.client_id).maybeSingle()
    : { data: null };
  const lines: Line[] = Array.isArray(p.data?.lines) ? p.data.lines : [];

  const facts = {
    company: { name: org?.name, city: org?.city, ...(org?.profile ?? {}) },
    customer: { name: client?.full_name, company: client?.company_name },
    project: {
      title: project?.title, type: project?.type, site: project?.address, notes: project?.description,
      requested_scope: project?.scope, quotation_needed_by: project?.due_date,
    },
    quotation: {
      total: p.amount, currency: p.currency, valid_until: p.valid_until,
      line_items: lines.slice(0, 80).map((l) => `${l.quantity} ${l.unit} · ${l.description}`),
      current_scope: p.data?.scope, notes: p.data?.notes, terms: p.data?.terms,
    },
  };

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: Deno.env.get("DRAFT_MODEL") ?? "claude-sonnet-5-5",
      max_tokens: 2000,
      messages: [{ role: "user", content: `${PROMPT}\n\nFacts:\n${JSON.stringify(facts, null, 1)}` }],
    }),
  });
  if (!res.ok) return fail(502, `The AI writer didn't answer (${res.status}). Try again in a minute.`);
  const out = await res.json();
  const text: string = out.content?.find((c: { type: string }) => c.type === "text")?.text ?? "";
  try {
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    return Response.json({
      cover_letter: str(json.cover_letter, 4000),
      highlights: (Array.isArray(json.highlights) ? json.highlights : []).map((h: unknown) => str(h, 300)).filter(Boolean).slice(0, 6),
      scope: str(json.scope, 2000),
    }, { headers: cors });
  } catch {
    return fail(502, "The AI writer's answer couldn't be read. Try again.");
  }
});
