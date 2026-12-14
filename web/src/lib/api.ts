// PLAN-N-BID frontend API — one function per action on the board.
// Reads hit Supabase's auto API (filtered by RLS); state changes call RPCs.
import { supabase } from "./supabase";

export type Role = "admin" | "client" | "vendor" | "supplier";
export type ProjectType = "window" | "stairs" | "glass";

export interface Profile {
  id: string; email: string; role: Role; status: "pending" | "approved" | "suspended";
  permissions: string[]; full_name: string | null; company_name: string | null;
  phone: string | null; data: Record<string, unknown>; onboarded: boolean;
}
export interface Project {
  id: string; client_id: string; title: string; type: ProjectType;
  status: "draft" | "submitted" | "quoted" | "accepted" | "closed";
  description: string | null; address: string | null; data: Record<string, unknown>;
  submitted_at: string | null; created_at: string;
}
export interface ProjectDocument {
  id: string; project_id: string; kind: "required" | "optional"; name: string; storage_path: string;
  mime_type: string | null; size_bytes: number | null;
  extraction_status: "none" | "pending" | "processing" | "done" | "failed";
  extracted_data: unknown; created_at: string;
}
export interface RateCardItem { item: string; unit: string; price: number }
export interface RateCard {
  id: string; vendor_id: string; name: string; project_type: ProjectType | null;
  currency: string; items: RateCardItem[]; is_active: boolean;
}
export interface Proposal {
  id: string; project_id: string; vendor_id: string; version_number: number;
  amount: number | null; currency: string; data: Record<string, unknown>; valid_until: string | null;
  status: "draft" | "sent" | "accepted" | "rejected" | "superseded" | "withdrawn";
  sent_at: string | null; decided_at: string | null; created_at: string;
}
export interface BidItem { item: string; quantity: number; unit?: string; spec?: string }
export interface BidRequest {
  id: string; project_id: string; vendor_id: string; title: string; items: BidItem[];
  due_date: string | null; status: "open" | "closed" | "awarded"; created_at: string;
}
export interface Bid {
  id: string; bid_request_id: string; supplier_id: string; version_number: number;
  amount: number; currency: string; data: Record<string, unknown>; notes: string | null;
  status: "submitted" | "accepted" | "rejected" | "superseded"; created_at: string;
}

const BUCKET = "project-documents";

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

// ---------- auth & onboarding ----------
export async function signUp(email: string, password: string, role: Exclude<Role, "admin">, fullName: string) {
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { role, full_name: fullName } } });
  if (error) throw new Error(error.message);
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
  if (error) throw new Error(error.message);
}
export async function verifyEmailCode(email: string, code: string) {
  const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  if (error) throw new Error(error.message);
  return data;
}
export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  return data;
}
export const signOut = () => supabase.auth.signOut();

export async function getMyProfile(): Promise<Profile | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  return unwrap(await supabase.from("profiles").select("*").eq("id", user.id).single());
}
/** Finishing onboarding emails the admins that a user is waiting for approval. */
export async function completeOnboarding(fields: {
  full_name: string; company_name?: string; phone?: string; data?: Record<string, unknown>;
}): Promise<Profile> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");
  return unwrap(await supabase.from("profiles").update({ ...fields, onboarded: true }).eq("id", user.id).select().single());
}
export const can = (p: Profile | null, perm: string) =>
  !!p && p.status === "approved" && (p.role === "admin" || p.permissions.includes(perm));

// ---------- admin ----------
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

// ---------- projects (clients create; approved vendors see submitted ones) ----------
export async function listProjects(status?: Project["status"]): Promise<Project[]> {
  let q = supabase.from("projects").select("*").order("created_at", { ascending: false });
  if (status) q = q.eq("status", status);
  return unwrap(await q);
}
export async function getProject(id: string) {
  return unwrap(await supabase.from("projects")
    .select("*, project_documents(*), proposals(*)").eq("id", id).single());
}
export async function createProject(input: {
  title: string; type: ProjectType; description?: string; address?: string; data?: Record<string, unknown>;
}): Promise<Project> {
  return unwrap(await supabase.from("projects").insert(input).select().single());
}
export async function updateDraftProject(id: string, patch: Partial<Pick<Project, "title" | "type" | "description" | "address" | "data">>) {
  return unwrap(await supabase.from("projects").update(patch).eq("id", id).select().single());
}
export async function uploadDocument(projectId: string, file: File, kind: "required" | "optional" = "optional"): Promise<ProjectDocument> {
  const safe = file.name.replace(/[^\w.\-]+/g, "_");
  const path = `${projectId}/${crypto.randomUUID()}-${safe}`;
  unwrap(await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false }));
  return unwrap(await supabase.from("project_documents").insert({
    project_id: projectId, name: file.name, storage_path: path, kind, mime_type: file.type, size_bytes: file.size,
  }).select().single());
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
/** POST /project-plan — AI extraction runs in the background; poll the document or subscribe. */
export async function extractPlan(documentId: string) {
  return unwrap(await supabase.functions.invoke("extract-plan", { body: { document_id: documentId } }));
}

// ---------- rate cards (vendor-private) ----------
export async function listRateCards(): Promise<RateCard[]> {
  return unwrap(await supabase.from("rate_cards").select("*").order("name"));
}
export async function saveRateCard(card: Partial<RateCard> & { name: string; items: RateCardItem[] }): Promise<RateCard> {
  const { id, vendor_id: _v, ...fields } = card;
  return id
    ? unwrap(await supabase.from("rate_cards").update(fields).eq("id", id).select().single())
    : unwrap(await supabase.from("rate_cards").insert(fields).select().single());
}
export async function deleteRateCard(id: string) {
  unwrap(await supabase.from("rate_cards").delete().eq("id", id));
}

// ---------- proposals (vendor -> client quotations, versioned) ----------
export async function listProposals(projectId?: string): Promise<Proposal[]> {
  let q = supabase.from("proposals").select("*").order("version_number", { ascending: false });
  if (projectId) q = q.eq("project_id", projectId);
  return unwrap(await q);
}
/** Creates the next version as a draft. Sent versions are frozen — revise by creating a new one. */
export async function createProposal(input: {
  project_id: string; amount?: number; currency?: string; data?: Record<string, unknown>; valid_until?: string;
}): Promise<Proposal> {
  return unwrap(await supabase.from("proposals").insert(input).select().single());
}
export async function updateDraftProposal(id: string, patch: Partial<Pick<Proposal, "amount" | "currency" | "data" | "valid_until">>) {
  return unwrap(await supabase.from("proposals").update(patch).eq("id", id).select().single());
}
export async function sendProposal(id: string): Promise<Proposal> {
  return unwrap(await supabase.rpc("send_proposal", { p_proposal_id: id }));
}
export async function decideProposal(id: string, decision: "accepted" | "rejected"): Promise<Proposal> {
  return unwrap(await supabase.rpc("decide_proposal", { p_proposal_id: id, p_decision: decision }));
}

// ---------- bid requests & bids (vendor <-> supplier) ----------
export async function listSuppliers(): Promise<Profile[]> {
  return unwrap(await supabase.from("profiles").select("*").eq("role", "supplier").eq("status", "approved"));
}
export async function createBidRequest(input: {
  project_id: string; title: string; items: BidItem[]; due_date?: string; supplier_ids: string[];
}): Promise<BidRequest> {
  const { supplier_ids, ...fields } = input;
  const br: BidRequest = unwrap(await supabase.from("bid_requests").insert(fields).select().single());
  if (supplier_ids.length) {
    unwrap(await supabase.from("bid_request_suppliers")
      .insert(supplier_ids.map((supplier_id) => ({ bid_request_id: br.id, supplier_id }))));
  }
  return br;
}
export async function inviteSuppliers(bidRequestId: string, supplierIds: string[]) {
  unwrap(await supabase.from("bid_request_suppliers")
    .insert(supplierIds.map((supplier_id) => ({ bid_request_id: bidRequestId, supplier_id }))));
}
/** Vendor: own requests with bids. Supplier: requests they were invited to (+ only their own bids). */
export async function listBidRequests(): Promise<(BidRequest & { bids: Bid[] })[]> {
  return unwrap(await supabase.from("bid_requests").select("*, bids(*)").order("created_at", { ascending: false }));
}
/** Supplier submits a bid; submitting again creates a new version and supersedes the old one. */
export async function submitBid(input: {
  bid_request_id: string; amount: number; currency?: string; data?: Record<string, unknown>; notes?: string;
}): Promise<Bid> {
  return unwrap(await supabase.from("bids").insert(input).select().single());
}
export async function awardBid(bidId: string): Promise<Bid> {
  return unwrap(await supabase.rpc("award_bid", { p_bid_id: bidId }));
}
export async function closeBidRequest(id: string): Promise<BidRequest> {
  return unwrap(await supabase.rpc("close_bid_request", { p_bid_request_id: id }));
}
