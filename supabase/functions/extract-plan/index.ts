// POST /project-plan  { document_id }  -> 202, extraction runs in the background.
// Reads the plan (PDF or image) with Claude and stores a draft takeoff in project_documents.extracted_data.
// Secrets: ANTHROPIC_API_KEY. Note: Edge Functions stop at 150 s wall clock (Free) / 400 s (paid);
// big plan sets need a worker (e.g. on App Runner) instead — same code, longer limit.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PROMPT = `You are a construction estimator. Read this plan and list every window, door, stair and glass
component you can find. Respond with JSON only, no prose, in this shape:
{"project_type":"window|stairs|glass","items":[{"tag":"W1","category":"window","description":"","width_in":0,
"height_in":0,"quantity":0,"material":"","location":"","confidence":0.0}],"notes":["anything unclear or missing"]}
Use null for anything you cannot read. Never guess quantities silently — add a note instead.`;

async function extract(doc: { id: string; storage_path: string; mime_type: string | null }) {
  try {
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
        max_tokens: 8000,
        messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }],
      }),
    });
    if (!res.ok) throw new Error(`claude ${res.status}: ${await res.text()}`);
    const out = await res.json();
    const text: string = out.content?.find((c: { type: string }) => c.type === "text")?.text ?? "";
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    await admin.from("project_documents")
      .update({ extraction_status: "done", extracted_data: json, extraction_error: null }).eq("id", doc.id);
  } catch (e) {
    await admin.from("project_documents")
      .update({ extraction_status: "failed", extraction_error: String(e).slice(0, 1000) }).eq("id", doc.id);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: cors });

  // Use the caller's JWT so RLS decides whether they may see this document.
  const asUser = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { document_id } = await req.json().catch(() => ({}));
  if (typeof document_id !== "string") {
    return Response.json({ error: "document_id is required" }, { status: 422, headers: cors });
  }
  const { data: doc } = await asUser.from("project_documents")
    .select("id, storage_path, mime_type, extraction_status").eq("id", document_id).maybeSingle();
  if (!doc) return Response.json({ error: "document not found" }, { status: 404, headers: cors });
  if (doc.extraction_status === "processing") {
    return Response.json({ status: "processing" }, { status: 202, headers: cors });
  }

  await admin.from("project_documents").update({ extraction_status: "processing" }).eq("id", doc.id);
  // @ts-ignore EdgeRuntime is provided by Supabase
  EdgeRuntime.waitUntil(extract(doc));
  return Response.json({ status: "processing", document_id: doc.id }, { status: 202, headers: cors });
});
