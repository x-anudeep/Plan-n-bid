// POST /project-plan  { document_id }  -> 202, extraction runs in the background.
// Reads the plan (PDF or image) with Claude and stores a draft takeoff in project_documents.extracted_data.
// Secrets: ANTHROPIC_API_KEY. Note: Edge Functions stop at 150 s wall clock (Free) / 400 s (paid);
// big plan sets need a worker (e.g. on App Runner) instead — same code, longer limit.
// If the runtime is killed mid-run the row stays "processing"; after STALE_MS anyone allowed
// to see the document may start it again (extraction_started_at tells how old the run is).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const STALE_MS = 10 * 60 * 1000;

const PROMPT = `You are an estimator for a windows, doors and glass contractor. Read this plan set and list every item
the contractor would price: windows, doors, storefront, frames, door hardware, glass, and (if shown) stairs and railings.
Group identical items into one line with their total quantity. Respond with JSON only, no prose, in this shape:
{"project_type":"window|door|stairs|glass","items":[{"tag":"W1","category":"window|door|storefront|frame|hardware|glass|stairs|railing|other",
"description":"","width_in":0,"height_in":0,"quantity":0,"unit":"ea|sf|lf|set|pr|ls","material":"","location":"","confidence":0.0}],
"notes":["anything unclear, missing or contradictory, with the sheet number"]}
Use null for anything you cannot read. Never guess quantities silently: use null and add a note instead.
confidence is 0 to 1: how sure you are about this line.`;

// Claude reads PDFs up to 32 MB; base64 adds a third.
const MAX_BYTES = 24 * 1024 * 1024;

async function extract(doc: { id: string; storage_path: string; mime_type: string | null; size_bytes: number | null }) {
  try {
    if ((doc.size_bytes ?? 0) > MAX_BYTES) throw new Error("This file is too big for the plan reader (24 MB max). Split the plan set and upload the sheets you need.");
    const { data: file, error } = await admin.storage.from("project-documents").download(doc.storage_path);
    if (error) throw error;
    const b64 = encodeBase64(new Uint8Array(await file.arrayBuffer()));
    const mime = doc.mime_type ?? "application/pdf";
    const source = { type: "base64", media_type: mime, data: b64 };
    const block = mime === "application/pdf" ? { type: "document", source } : { type: "image", source };

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!, "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: Deno.env.get("EXTRACT_MODEL") ?? "claude-sonnet-5-5",
        max_tokens: 16000,
        messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }],
      }),
    });
    if (!res.ok) throw new Error(`claude ${res.status}: ${await res.text()}`);
    const out = await res.json();
    const text: string = out.content?.find((c: { type: string }) => c.type === "text")?.text ?? "";
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    await admin.from("project_documents")
      .update({ extraction_status: "done", extracted_data: json, extraction_error: null, extraction_started_at: null })
      .eq("id", doc.id);
  } catch (e) {
    await admin.from("project_documents")
      .update({ extraction_status: "failed", extraction_error: String(e).slice(0, 1000), extraction_started_at: null })
      .eq("id", doc.id);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: cors });

  // Use the caller's JWT so RLS decides whether they may see this document.
  const asUser = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  // No key yet: say so before claiming anything, so nothing is left "processing".
  if (!Deno.env.get("ANTHROPIC_API_KEY")) {
    return Response.json({ error: "AI plan reading isn't switched on yet. Add the items by hand for now." }, { status: 503, headers: cors });
  }
  const { data: who } = await asUser.auth.getUser();
  const { document_id } = await req.json().catch(() => ({}));
  if (typeof document_id !== "string") {
    return Response.json({ error: "document_id is required" }, { status: 422, headers: cors });
  }
  const { data: doc } = await asUser.from("project_documents")
    .select("id, storage_path, mime_type, size_bytes, extraction_status, extraction_started_at").eq("id", document_id).maybeSingle();
  if (!doc) return Response.json({ error: "document not found" }, { status: 404, headers: cors });
  const started = doc.extraction_started_at ? Date.parse(doc.extraction_started_at) : 0;
  if (doc.extraction_status === "processing" && Date.now() - started < STALE_MS) {
    return Response.json({ status: "processing", document_id: doc.id }, { status: 202, headers: cors });
  }

  // Claim the run; the filter makes two simultaneous starts produce one run.
  const now = new Date().toISOString();
  let claim = admin.from("project_documents")
    .update({ extraction_status: "processing", extraction_started_at: now, extraction_error: null, extraction_requested_by: who?.user?.id ?? null })
    .eq("id", doc.id);
  claim = doc.extraction_status === "processing"
    ? (doc.extraction_started_at
      ? claim.eq("extraction_status", "processing").eq("extraction_started_at", doc.extraction_started_at)
      : claim.eq("extraction_status", "processing").is("extraction_started_at", null)) // runs from before this column
    : claim.neq("extraction_status", "processing");
  const { data: claimed } = await claim.select("id");
  if (!claimed?.length) return Response.json({ status: "processing", document_id: doc.id }, { status: 202, headers: cors });
  // @ts-ignore EdgeRuntime is provided by Supabase
  EdgeRuntime.waitUntil(extract(doc));
  return Response.json({ status: "processing", document_id: doc.id }, { status: 202, headers: cors });
});
