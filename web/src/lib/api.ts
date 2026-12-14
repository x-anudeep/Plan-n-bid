// PLAN-N-BID frontend API — one function per action on the board.
// Reads hit Supabase's auto API (filtered by RLS); state changes call RPCs.
import { supabase } from "./supabase";

export type Role = "admin" | "client" | "vendor" | "supplier";
export type ProjectType = "window" | "stairs" | "glass";
export const PROJECT_TYPES: ProjectType[] = ["window", "stairs", "glass"];

export interface Profile {
  id: string; email: string; role: Role; status: "pending" | "approved" | "suspended";
  permissions: string[]; full_name: string | null; company_name: string | null;
  phone: string | null; data: Record<string, unknown>; onboarded: boolean;
  created_at: string; updated_at: string;
}
/** What other users may see of a profile (embedded in lists). */
export type ProfileRef = Pick<Profile, "id" | "full_name" | "company_name">;
export type ProjectStatus = "draft" | "submitted" | "quoted" | "accepted" | "closed";
export interface Project {
  id: string; client_id: string; title: string; type: ProjectType;
  status: ProjectStatus;
  description: string | null; address: string | null; data: Record<string, unknown>;
  submitted_at: string | null; created_at: string; updated_at: string;
}
export type ExtractionStatus = "none" | "pending" | "processing" | "done" | "failed";
export interface ProjectDocument {
  id: string; project_id: string; uploaded_by: string; kind: "required" | "optional"; name: string; storage_path: string;
  mime_type: string | null; size_bytes: number | null;
  extraction_status: ExtractionStatus; extraction_error: string | null;
  extraction_started_at?: string | null;
  extracted_data: ExtractedPlan | null; created_at: string;
}
/** Shape `extract-plan` asks Claude for. */
export interface ExtractedItem {
  tag: string | null; category: string | null; description: string | null;
  width_in: number | null; height_in: number | null; quantity: number | null;
  material: string | null; location: string | null; confidence: number | null;
}
export interface ExtractedPlan { project_type: ProjectType | null; items: ExtractedItem[]; notes: string[] }

export interface RateCardItem { item: string; unit: string; price: number }
export interface RateCard {
  id: string; vendor_id: string; name: string; project_type: ProjectType | null;
  currency: string; items: RateCardItem[]; is_active: boolean; created_at: string; updated_at: string;
}
export interface ProposalLine { description: string; quantity: number; unit: string; unit_price: number }
/** Stored in `proposals.data`. */
export interface ProposalData { lines?: ProposalLine[]; scope?: string; notes?: string; terms?: string }
export type ProposalStatus = "draft" | "sent" | "accepted" | "rejected" | "superseded" | "withdrawn" | "revision_requested";
export interface Proposal {
  id: string; project_id: string; vendor_id: string; version_number: number;
  amount: number | null; currency: string; data: ProposalData; valid_until: string | null;
  status: ProposalStatus; decision_note?: string | null;
  sent_at: string | null; decided_at: string | null; created_at: string; updated_at: string;
}
export interface BidItem { item: string; quantity: number; unit?: string; spec?: string }
export type BidRequestStatus = "open" | "closed" | "awarded";
export interface BidRequest {
  id: string; project_id: string; vendor_id: string; title: string; items: BidItem[];
  due_date: string | null; status: BidRequestStatus; created_at: string; updated_at: string;
}
/** Stored in `bids.data`: one price per bid-request item (same order). */
export interface BidData { prices?: { item: string; unit_price: number }[]; lead_time_days?: number | null }
export type BidStatus = "submitted" | "accepted" | "rejected" | "superseded";
export interface Bid {
  id: string; bid_request_id: string; supplier_id: string; version_number: number;
  amount: number; currency: string; data: BidData; notes: string | null;
  status: BidStatus; created_at: string;
}
export interface EmailOutboxRow {
  id: number; to_email: string; template: string; payload: Record<string, unknown>;
  status: "pending" | "sending" | "sent" | "failed"; attempts: number; last_error: string | null;
  created_at: string; sent_at: string | null;
}

// Embedded shapes returned by the list/detail reads below.
export type ProposalWithRefs = Proposal & {
  vendor: ProfileRef | null; project: Pick<Project, "id" | "title" | "type" | "status" | "client_id"> | null;
};
export type ProjectListItem = Project & {
  client: ProfileRef | null;
  proposals: Pick<Proposal, "id" | "vendor_id" | "status" | "version_number" | "amount" | "currency">[];
  project_documents: Pick<ProjectDocument, "id">[];
};
export type ProjectDetail = Project & {
  client: (ProfileRef & Pick<Profile, "email" | "phone">) | null;
  project_documents: ProjectDocument[];
  proposals: (Proposal & { vendor: ProfileRef | null })[];
};
export type BidWithSupplier = Bid & { supplier: ProfileRef | null };
export type BidRequestWithRefs = BidRequest & {
  project: Pick<Project, "id" | "title" | "type"> | null;
  vendor: ProfileRef | null;
  bids: BidWithSupplier[];
  bid_request_suppliers: { supplier_id: string; invited_at: string; supplier: ProfileRef | null }[];
};

const BUCKET = "project-documents";

// ---------- errors ----------
/** Every failure from this module. `code` is the Postgres/PostgREST/Auth code when there is one. */
export class ApiError extends Error {
  readonly code: string | null;
  readonly detail: string;
  constructor(message: string, code: string | null = null, detail = message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.detail = detail;
  }
}
export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

const NOT_FOUND = "We couldn't find that. It may have been removed, or you don't have access to it.";
const FRIENDLY: Record<string, string> = {
  "42501": "You're not allowed to do that. If your account is new, an admin may still need to approve it.",
  P0002: NOT_FOUND,
  PGRST116: NOT_FOUND,
  "22023": "That change isn't allowed right now.",
  "23505": "That already exists.",
  "23514": "Some of the values aren't valid. Check the form and try again.",
  "23503": "That refers to something that no longer exists.",
  "22P02": "Some of the values aren't valid. Check the form and try again.",
};
// Database internals we never show as-is.
const RAW = /row-level security|permission denied|violates|duplicate key|invalid input syntax|JSON object requested/i;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Turns any error into an ApiError with a message a person can act on. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const err = (e ?? {}) as { message?: string; code?: string; status?: number; name?: string };
  const raw = typeof err.message === "string" ? err.message : String(e);
  const code = typeof err.code === "string" && err.code ? err.code : null;
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return new ApiError("Can't reach the server. Check your connection and try again.", "network", raw);
  }
  // Our RPCs raise readable messages for these codes; keep them unless they are DB internals.
  if (code && ["42501", "22023", "P0002"].includes(code) && !RAW.test(raw)) return new ApiError(capital(raw), code, raw);
  if (code && FRIENDLY[code]) return new ApiError(FRIENDLY[code], code, raw);
  return new ApiError(raw && !RAW.test(raw) ? capital(raw) : "Something went wrong. Try again.", code, raw);
}

const AUTH_MESSAGES: Record<string, string> = {
  otp_disabled: "There's no account with this email yet. Sign up first.",
  signup_disabled: "There's no account with this email yet. Sign up first.",
  otp_expired: "That code is wrong or has expired. Check the latest email, or send a new code.",
  over_email_send_rate_limit: "Too many emails sent to this address. Wait a minute, then try again.",
  over_request_rate_limit: "Too many attempts. Wait a minute, then try again.",
  email_address_invalid: "Enter a valid email address, like you@company.com.",
  email_address_not_authorized: "We can't send email to this address. Use a different one.",
  user_banned: "This account has been blocked. Contact an admin.",
};
/** Supabase Auth errors → readable sign-in messages. */
export function toAuthError(e: unknown): ApiError {
  const err = (e ?? {}) as { message?: string; code?: string; status?: number };
  const msg = err.message ?? "";
  const code = err.code ?? null;
  if (code && AUTH_MESSAGES[code]) return new ApiError(AUTH_MESSAGES[code], code, msg);
  if (/signups not allowed/i.test(msg)) return new ApiError(AUTH_MESSAGES.otp_disabled!, "otp_disabled", msg);
  if (/token has expired|invalid/i.test(msg) && /otp|token/i.test(msg)) return new ApiError(AUTH_MESSAGES.otp_expired!, "otp_expired", msg);
  if (err.status === 429) return new ApiError(AUTH_MESSAGES.over_request_rate_limit!, "rate_limit", msg);
  return toApiError(e);
}

function unwrap<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw toApiError(error);
  return data as T;
}

// ---------- auth & onboarding ----------
export async function signUp(email: string, password: string, role: Exclude<Role, "admin">, fullName: string) {
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { role, full_name: fullName } } });
  if (error) throw toAuthError(error);
  return data;
}
/** Passwordless (matches the existing 6-digit-code screens). `role` is only used the first time an email signs up. */
export async function sendEmailCode(email: string, signUp?: { role: Exclude<Role, "admin">; fullName?: string }) {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: !!signUp,
      data: signUp ? { role: signUp.role, full_name: signUp.fullName ?? null } : undefined,
    },
  });
  if (error) throw toAuthError(error);
}
export async function verifyEmailCode(email: string, code: string) {
  const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  if (error) throw toAuthError(error);
  return data;
}
export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw toAuthError(error);
  return data;
}
export const signOut = () => supabase.auth.signOut();

/** Calls `cb` when the user signs in or out (or the token refreshes). Returns an unsubscribe function. */
export function onAuthChange(cb: (signedIn: boolean) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => cb(!!session));
  return () => data.subscription.unsubscribe();
}

async function myUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function getMyProfile(): Promise<Profile | null> {
  const id = await myUserId();
  if (!id) return null;
  return unwrap(await supabase.from("profiles").select("*").eq("id", id).maybeSingle());
}
/** Finishing onboarding emails the admins that a user is waiting for approval. */
export async function completeOnboarding(fields: {
  full_name: string; company_name?: string; phone?: string; data?: Record<string, unknown>;
}): Promise<Profile> {
  const id = await myUserId();
  if (!id) throw new ApiError("You're signed out. Sign in again.", "not_signed_in");
  return unwrap(await supabase.from("profiles").update({ ...fields, onboarded: true }).eq("id", id).select().single());
}
export const can = (p: Profile | null, perm: string) =>
  !!p && p.status === "approved" && (p.role === "admin" || p.permissions.includes(perm));

// ---------- admin ----------
export const ROLE_PERMISSIONS: Record<Exclude<Role, "admin">, string[]> = {
  client: ["project.submit"],
  vendor: ["proposal.create", "bid_request.create", "ratecard.manage"],
  supplier: ["bid.submit"],
};
export async function listUsers(filter?: { status?: Profile["status"]; role?: Role }): Promise<Profile[]> {
  let q = supabase.from("profiles").select("*").order("created_at", { ascending: false });
  if (filter?.status) q = q.eq("status", filter.status);
  if (filter?.role) q = q.eq("role", filter.role);
  return unwrap(await q);
}
/** permissions omitted -> role defaults (client: project.submit; vendor: proposal.create, bid_request.create, ratecard.manage; supplier: bid.submit) */
export async function approveUser(userId: string, permissions?: string[]): Promise<Profile> {
  return unwrap(await supabase.rpc("approve_user", { p_user_id: userId, p_permissions: permissions ?? null }));
}
export async function suspendUser(userId: string): Promise<Profile> {
  return unwrap(await supabase.rpc("suspend_user", { p_user_id: userId }));
}
/** Suspended -> approved again, without re-sending the "approved" email. */
export async function reactivateUser(userId: string): Promise<Profile> {
  return unwrap(await supabase.rpc("reactivate_user", { p_user_id: userId }));
}
export async function setUserPermissions(userId: string, permissions: string[]): Promise<Profile> {
  return unwrap(await supabase.rpc("set_user_permissions", { p_user_id: userId, p_permissions: permissions }));
}
/** Admin only (the database guard allows admins to change role). Resets permissions to the new role's defaults. */
export async function setUserRole(userId: string, role: Exclude<Role, "admin">): Promise<Profile> {
  return unwrap(await supabase.from("profiles")
    .update({ role, permissions: ROLE_PERMISSIONS[role] }).eq("id", userId).select().single());
}
export async function listEmailOutbox(limit = 200): Promise<EmailOutboxRow[]> {
  return unwrap(await supabase.from("email_outbox").select("*").order("created_at", { ascending: false }).limit(limit));
}
/** Admin only: failed emails go back to pending (attempts reset). Returns how many. */
export async function retryFailedEmails(): Promise<number> {
  return unwrap(await supabase.rpc("retry_failed_emails"));
}
/** Admin only: run the email sender now instead of waiting for the next webhook. */
export async function sendQueuedEmails(): Promise<{ claimed: number; sent: number }> {
  const { data, error } = await supabase.functions.invoke("send-emails", { body: {} });
  if (error) throw new ApiError("Couldn't reach the email sender. The emails stay queued; try again.", "function", String(error));
  return data;
}

// ---------- projects (clients create; approved vendors see submitted ones) ----------
const PROFILE_REF = "id, full_name, company_name";
export async function listProjects(status?: Project["status"]): Promise<ProjectListItem[]> {
  let q = supabase.from("projects")
    .select(`*, client:profiles!client_id(${PROFILE_REF}), proposals(id, vendor_id, status, version_number, amount, currency), project_documents(id)`)
    .order("created_at", { ascending: false });
  if (status) q = q.eq("status", status);
  return unwrap(await q);
}
export async function getProject(id: string): Promise<ProjectDetail> {
  return unwrap(await supabase.from("projects")
    .select(`*, client:profiles!client_id(${PROFILE_REF}, email, phone), project_documents(*), proposals(*, vendor:profiles!vendor_id(${PROFILE_REF}))`)
    .eq("id", id)
    .order("created_at", { referencedTable: "project_documents" })
    .order("version_number", { referencedTable: "proposals", ascending: false })
    .single());
}
export async function createProject(input: {
  title: string; type: ProjectType; description?: string; address?: string; data?: Record<string, unknown>;
}): Promise<Project> {
  return unwrap(await supabase.from("projects").insert(input).select().single());
}
export async function updateDraftProject(id: string, patch: Partial<Pick<Project, "title" | "type" | "description" | "address" | "data">>): Promise<Project> {
  return unwrap(await supabase.from("projects").update(patch).eq("id", id).select().single());
}
/** Drafts only: removes the plan files, then the project (documents cascade). */
export async function deleteDraftProject(id: string) {
  const docs: Pick<ProjectDocument, "storage_path">[] =
    unwrap(await supabase.from("project_documents").select("storage_path").eq("project_id", id));
  if (docs.length) unwrap(await supabase.storage.from(BUCKET).remove(docs.map((d) => d.storage_path)));
  unwrap(await supabase.from("projects").delete().eq("id", id));
}
export async function uploadDocument(projectId: string, file: File, kind: "required" | "optional" = "optional"): Promise<ProjectDocument> {
  const safe = file.name.replace(/[^\w.\-]+/g, "_");
  const path = `${projectId}/${crypto.randomUUID()}-${safe}`;
  unwrap(await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false }));
  return unwrap(await supabase.from("project_documents").insert({
    project_id: projectId, name: file.name, storage_path: path, kind, mime_type: file.type, size_bytes: file.size,
  }).select().single());
}
/** Drafts only (the database refuses otherwise). */
export async function deleteDocument(doc: Pick<ProjectDocument, "id" | "storage_path">) {
  unwrap(await supabase.storage.from(BUCKET).remove([doc.storage_path]));
  unwrap(await supabase.from("project_documents").delete().eq("id", doc.id));
}
/** Documents of one project (suppliers use this: they can't read the project row itself). */
export async function listProjectDocuments(projectId: string): Promise<ProjectDocument[]> {
  return unwrap(await supabase.from("project_documents").select("*").eq("project_id", projectId).order("created_at"));
}
/** Supplier: the five project fields they may see, for projects behind bid requests they're invited to. */
export type SupplierProject = Pick<Project, "id" | "title" | "type" | "address" | "description">;
export async function supplierProjects(): Promise<SupplierProject[]> {
  return unwrap(await supabase.rpc("supplier_projects"));
}
export async function getDocument(id: string): Promise<ProjectDocument> {
  return unwrap(await supabase.from("project_documents").select("*").eq("id", id).single());
}
export async function getDocumentUrl(storagePath: string, seconds = 300): Promise<string> {
  return unwrap(await supabase.storage.from(BUCKET).createSignedUrl(storagePath, seconds)).signedUrl;
}
export async function submitProject(id: string): Promise<Project> {
  return unwrap(await supabase.rpc("submit_project", { p_project_id: id }));
}
export async function closeProject(id: string): Promise<Project> {
  return unwrap(await supabase.rpc("close_project", { p_project_id: id }));
}
/** POST /project-plan — AI extraction runs in the background; poll the document with getDocument(). */
export async function extractPlan(documentId: string): Promise<{ status: string; document_id?: string }> {
  const { data, error } = await supabase.functions.invoke("extract-plan", { body: { document_id: documentId } });
  if (error) {
    // FunctionsHttpError carries the response; its JSON body has { error }.
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new ApiError(body?.error ? capital(String(body.error)) : "Couldn't start the plan reader. Try again.", "function", String(error));
  }
  return data;
}

// ---------- rate cards (vendor-private) ----------
export async function listRateCards(): Promise<RateCard[]> {
  return unwrap(await supabase.from("rate_cards").select("*").order("name"));
}
export async function saveRateCard(card: Partial<RateCard> & { name: string; items: RateCardItem[] }): Promise<RateCard> {
  const { id, vendor_id: _v, created_at: _c, updated_at: _u, ...fields } = card;
  return id
    ? unwrap(await supabase.from("rate_cards").update(fields).eq("id", id).select().single())
    : unwrap(await supabase.from("rate_cards").insert(fields).select().single());
}
export async function deleteRateCard(id: string) {
  unwrap(await supabase.from("rate_cards").delete().eq("id", id));
}

// ---------- proposals (vendor -> client quotations, versioned) ----------
const PROPOSAL_REFS = `*, vendor:profiles!vendor_id(${PROFILE_REF}), project:projects(id, title, type, status, client_id)`;
export async function listProposals(projectId?: string): Promise<ProposalWithRefs[]> {
  let q = supabase.from("proposals").select(PROPOSAL_REFS).order("created_at", { ascending: false });
  if (projectId) q = q.eq("project_id", projectId);
  return unwrap(await q);
}
export async function getProposal(id: string): Promise<ProposalWithRefs> {
  return unwrap(await supabase.from("proposals").select(PROPOSAL_REFS).eq("id", id).single());
}
/** Creates the next version as a draft. Sent versions are frozen — revise by creating a new one. */
export async function createProposal(input: {
  project_id: string; amount?: number | null; currency?: string; data?: ProposalData; valid_until?: string | null;
}): Promise<Proposal> {
  return unwrap(await supabase.from("proposals").insert(input).select().single());
}
export async function updateDraftProposal(id: string, patch: Partial<Pick<Proposal, "amount" | "currency" | "data" | "valid_until">>): Promise<Proposal> {
  return unwrap(await supabase.from("proposals").update(patch).eq("id", id).select().single());
}
export async function deleteDraftProposal(id: string) {
  unwrap(await supabase.from("proposals").delete().eq("id", id));
}
export async function sendProposal(id: string): Promise<Proposal> {
  return unwrap(await supabase.rpc("send_proposal", { p_proposal_id: id }));
}
/** Vendor takes back a sent proposal (sent -> withdrawn). */
export async function withdrawProposal(id: string): Promise<Proposal> {
  return unwrap(await supabase.rpc("withdraw_proposal", { p_proposal_id: id }));
}
/** Client: accept, decline, or ask the vendor for a new version (with an optional note). */
export async function decideProposal(id: string, decision: "accepted" | "rejected" | "revision_requested", note?: string): Promise<Proposal> {
  return unwrap(await supabase.rpc("decide_proposal", { p_proposal_id: id, p_decision: decision, p_note: note?.trim() || null }));
}

// ---------- bid requests & bids (vendor <-> supplier) ----------
export async function listSuppliers(): Promise<Profile[]> {
  return unwrap(await supabase.from("profiles").select("*").eq("role", "supplier").eq("status", "approved").order("company_name"));
}
/** One transaction: the request and its invitations (emails go to each supplier). */
export async function createBidRequest(input: {
  project_id: string; title: string; items: BidItem[]; due_date?: string | null; supplier_ids: string[];
}): Promise<BidRequest> {
  return unwrap(await supabase.rpc("create_bid_request", {
    p_project_id: input.project_id, p_title: input.title, p_items: input.items,
    p_due_date: input.due_date || null, p_supplier_ids: input.supplier_ids,
  }));
}
export async function inviteSuppliers(bidRequestId: string, supplierIds: string[]) {
  unwrap(await supabase.from("bid_request_suppliers")
    .insert(supplierIds.map((supplier_id) => ({ bid_request_id: bidRequestId, supplier_id }))));
}
const BID_REQUEST_REFS = `*, project:projects(id, title, type), vendor:profiles!vendor_id(${PROFILE_REF}),
  bids(*, supplier:profiles!supplier_id(${PROFILE_REF})),
  bid_request_suppliers(supplier_id, invited_at, supplier:profiles!supplier_id(${PROFILE_REF}))`;
/** Vendor: own requests with bids. Supplier: requests they were invited to (+ only their own bids). */
export async function listBidRequests(projectId?: string): Promise<BidRequestWithRefs[]> {
  let q = supabase.from("bid_requests").select(BID_REQUEST_REFS).order("created_at", { ascending: false });
  if (projectId) q = q.eq("project_id", projectId);
  return unwrap(await q);
}
export async function getBidRequest(id: string): Promise<BidRequestWithRefs> {
  return unwrap(await supabase.from("bid_requests").select(BID_REQUEST_REFS).eq("id", id)
    .order("version_number", { referencedTable: "bids", ascending: false }).single());
}
/** Supplier submits a bid; submitting again creates a new version and supersedes the old one. */
export async function submitBid(input: {
  bid_request_id: string; amount: number; currency?: string; data?: BidData; notes?: string | null;
}): Promise<Bid> {
  return unwrap(await supabase.from("bids").insert(input).select().single());
}
export async function awardBid(bidId: string): Promise<Bid> {
  return unwrap(await supabase.rpc("award_bid", { p_bid_id: bidId }));
}
export async function closeBidRequest(id: string): Promise<BidRequest> {
  return unwrap(await supabase.rpc("close_bid_request", { p_bid_request_id: id }));
}
