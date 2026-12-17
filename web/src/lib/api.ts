// PLAN-N-BID frontend API — one function per action on the board.
// Reads hit Supabase's auto API (filtered by RLS); state changes call RPCs.
// In mock mode (VITE_MOCK=1) Vite swaps this file for api.mock.ts; both re-export api.shared.ts.
import { supabase } from "./supabase";
import {
  ApiError, toApiError, toAuthError, ROLE_PERMISSIONS, passwordProblem,
  type Role, type ProjectType, type Profile, type Project, type ProjectDocument, type RateCardItem, type RateCard, type ProposalData, type Proposal, type BidItem, type BidRequest, type BidData, type Bid, type EmailOutboxRow, type ProposalWithRefs, type ProjectListItem, type ProjectDetail, type BidRequestWithRefs, type SupplierProject,
  type Org, type OrgProfile, type OrgRole, type OrgInvite, type MyOrgInvite, type TeamMember,
  type Restricted, type ProjectVendor, type ProjectMessage, type AdminOrg,
  type CustomerInvite, type CustomerInviteInfo, type MyCustomerInvite, type MyVendor, type OrgCustomer, type ProposalDraftText,
  type TakeoffLine, type TakeoffLineInput, type Estimate, type EstimateComponent, type EstimateComponentInput, type EstimateSettings,
} from "./api.shared";
export * from "./api.shared";

const BUCKET = "project-documents";
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function unwrap<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw toApiError(error);
  return data as T;
}

// ---------- auth & onboarding ----------
/** Passwordless (matches the existing 6-digit-code screens). `role` is only used the first time an email signs up. */
export async function sendEmailCode(email: string, signUp?: { role: Exclude<Role, "admin">; fullName?: string }) {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: !!signUp,
      // The emailed link comes back to this app (local dev or the live site); both are in Auth's redirect list.
      emailRedirectTo: `${window.location.origin}/`,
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
/** Sign-up with a password: no email is sent when the project doesn't require email confirmation, so Supabase's
 *  email limit doesn't apply. Returns `confirm: true` when Supabase still emailed a confirmation link / code instead. */
export async function signUpWithPassword(email: string, password: string, signUp: { role: Exclude<Role, "admin">; fullName?: string }): Promise<{ confirm: boolean }> {
  const problem = passwordProblem(password);
  if (problem) throw new ApiError(problem, "weak_password");
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { emailRedirectTo: `${window.location.origin}/`, data: { role: signUp.role, full_name: signUp.fullName ?? null } },
  });
  if (error) throw toAuthError(error);
  // An existing email comes back with no identities (Supabase hides whether it exists).
  if (data.user && !data.user.identities?.length) throw new ApiError("This email already has an account. Sign in instead.", "user_already_exists");
  return { confirm: !data.session };
}
/** Password sign-in (only for users who set a password; email codes always work). */
export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw toAuthError(error);
  return data;
}
/** Emails a reset link that opens /reset-password signed in (Supabase sends it; it never says whether the email exists). */
export async function requestPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
  if (error) throw toAuthError(error);
}
/** Sets or changes the signed-in user's password. */
export async function updatePassword(password: string) {
  const problem = passwordProblem(password);
  if (problem) throw new ApiError(problem, "weak_password");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw toAuthError(error);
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
  return unwrap(await supabase.from("profiles").select("*, org:orgs(id, name, city)").eq("id", id).maybeSingle());
}
/** Finishing onboarding emails the admins that a user is waiting for approval. */
export async function completeOnboarding(fields: {
  full_name: string; company_name?: string; phone?: string; data?: Record<string, unknown>;
}): Promise<Profile> {
  const id = await myUserId();
  if (!id) throw new ApiError("You're signed out. Sign in again.", "not_signed_in");
  return unwrap(await supabase.from("profiles").update({ ...fields, onboarded: true }).eq("id", id).select().single());
}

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
const ORG_REF = "id, name, city, profile";
export async function listProjects(status?: Project["status"]): Promise<ProjectListItem[]> {
  let q = supabase.from("projects")
    .select(`*, client:profiles!client_id(${PROFILE_REF}), proposals(id, vendor_id, org_id, status, version_number, amount, currency, sent_at, decided_at), project_documents(id), project_vendors(org_id, status, expected_by)`)
    .order("created_at", { ascending: false });
  if (status) q = q.eq("status", status);
  return unwrap(await q);
}
export async function getProject(id: string): Promise<ProjectDetail> {
  return unwrap(await supabase.from("projects")
    .select(`*, client:profiles!client_id(${PROFILE_REF}, email, phone), project_documents(*), proposals(*, vendor:profiles!vendor_id(${PROFILE_REF}), org:orgs(${ORG_REF})), `
      + `project_vendors(*, org:orgs(${ORG_REF}), estimator:profiles!estimator_id(${PROFILE_REF})), project_messages(*, author:profiles!author_id(${PROFILE_REF}))`)
    .eq("id", id)
    .order("created_at", { referencedTable: "project_documents" })
    .order("created_at", { referencedTable: "project_messages" })
    .order("version_number", { referencedTable: "proposals", ascending: false })
    .single());
}
export async function createProject(input: {
  title: string; type: ProjectType; description?: string; address?: string; data?: Record<string, unknown>;
  due_date?: string | null; scope?: string[]; restricted?: Restricted; org_id?: string | null;
}): Promise<Project> {
  return unwrap(await supabase.from("projects").insert(input).select().single());
}
export async function updateDraftProject(id: string, patch: Partial<Pick<Project, "title" | "type" | "description" | "address" | "data" | "due_date" | "scope" | "restricted" | "org_id">>): Promise<Project> {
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
  const safe = file.name.replace(/[^\w.-]+/g, "_");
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
/** Client withdraws (or admin closes) a request; vendors working on it are emailed. */
export async function closeProject(id: string): Promise<Project> {
  return unwrap(await supabase.rpc("close_project", { p_project_id: id }));
}
/** Client changes a sent request (submitted / quoted). Vendors who took it on see a summary of what changed. */
export async function updateRequest(id: string, fields: {
  title: string; due_date: string | null; address: string | null; description: string | null; scope: string[]; restricted: Restricted;
}): Promise<Project> {
  return unwrap(await supabase.rpc("update_request", {
    p_project_id: id, p_title: fields.title, p_due_date: fields.due_date || null, p_address: fields.address,
    p_description: fields.description, p_scope: fields.scope, p_restricted: fields.restricted,
  }));
}
/** Vendor (needs project.assign): take on a request and name the estimator, or decline it with a reason. */
export async function respondToRequest(projectId: string, response:
  | { accept: true; estimatorId?: string; expectedBy?: string | null }
  | { accept: false; reason: string }): Promise<ProjectVendor> {
  return unwrap(await supabase.rpc("respond_to_request", response.accept
    ? { p_project_id: projectId, p_accept: true, p_estimator_id: response.estimatorId ?? null, p_expected_by: response.expectedBy || null }
    : { p_project_id: projectId, p_accept: false, p_reason: response.reason }));
}
/** Customer: a note to every vendor (orgId omitted) or a reply to one company. Vendor: writes in their company's thread. */
export async function postProjectMessage(projectId: string, body: string, orgId?: string | null): Promise<ProjectMessage> {
  return unwrap(await supabase.rpc("post_project_message", { p_project_id: projectId, p_body: body, p_org_id: orgId ?? null }));
}
/** POST /project-plan — AI extraction runs in the background; poll the document with getDocument().
 *  Until ANTHROPIC_API_KEY is set the function answers "isn't switched on yet" (code "function"). */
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
const PROPOSAL_REFS = `*, vendor:profiles!vendor_id(${PROFILE_REF}), project:projects(id, title, type, status, client_id), org:orgs(${ORG_REF})`;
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
export async function decideProposal(id: string, decision: "accepted" | "rejected" | "revision_requested", note?: string, reference?: string): Promise<Proposal> {
  return unwrap(await supabase.rpc("decide_proposal", {
    p_proposal_id: id, p_decision: decision, p_note: note?.trim() || null, p_reference: reference?.trim() || null,
  }));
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

// ---------- vendor team & company (Phase 9) ----------
/** The signed-in vendor's company (null for everyone else). */
export async function getMyOrg(): Promise<Org | null> {
  const me = await getMyProfile();
  if (!me?.org_id) return null;
  return unwrap(await supabase.from("orgs").select("*").eq("id", me.org_id).maybeSingle());
}
/** Any company's public page (name, city, "Why us" profile). */
export async function getOrg(id: string): Promise<Org> {
  return unwrap(await supabase.from("orgs").select("*").eq("id", id).single());
}
/** Team admins: company name, city and the "Why us" page. */
export async function updateMyOrg(patch: { name?: string; city?: string | null; profile?: OrgProfile }): Promise<Org> {
  const me = await getMyProfile();
  if (!me?.org_id) throw new ApiError("You're not on a vendor team.", "42501");
  const rows: Org[] = unwrap(await supabase.from("orgs").update(patch).eq("id", me.org_id).select());
  if (!rows.length) throw new ApiError("Only your team admin can change the company page.", "42501");
  return rows[0]!;
}
/** Everyone on my team (any status), with their last sign-in. */
export async function listTeam(): Promise<TeamMember[]> {
  return unwrap(await supabase.rpc("team_members"));
}
/** Team admins: invites not yet accepted or withdrawn. Admins pass a company id. */
export async function listOrgInvites(orgId?: string): Promise<OrgInvite[]> {
  let q = supabase.from("org_invites").select("*").is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false });
  if (orgId) q = q.eq("org_id", orgId);
  return unwrap(await q);
}
/** Emails each address a sign-up link (valid 7 days). Signing up with it joins the team, already approved.
 *  Admins pass `orgId` to invite into any company. */
export async function inviteTeamMembers(emails: string[], role: OrgRole, orgId?: string): Promise<OrgInvite[]> {
  return unwrap(await supabase.rpc("invite_team_members", { p_emails: emails, p_role: role, p_org_id: orgId ?? null }));
}
/** Admin: every vendor company with member and invite counts. */
export async function listOrgsAdmin(): Promise<AdminOrg[]> {
  return unwrap(await supabase.rpc("admin_orgs"));
}
/** Admin: a new vendor company; its first admin gets an invite email and joins it on sign-up. */
export async function adminCreateOrg(input: { name: string; city?: string | null; ownerEmail: string }): Promise<Org> {
  return unwrap(await supabase.rpc("admin_create_org", { p_name: input.name, p_city: input.city ?? null, p_owner_email: input.ownerEmail }));
}
/** Admin: the people in one company. */
export async function listOrgMembers(orgId: string): Promise<Profile[]> {
  return unwrap(await supabase.from("profiles").select("*").eq("org_id", orgId).order("created_at"));
}
export async function resendOrgInvite(id: string): Promise<OrgInvite> {
  return unwrap(await supabase.rpc("resend_org_invite", { p_invite_id: id }));
}
export async function revokeOrgInvite(id: string): Promise<OrgInvite> {
  return unwrap(await supabase.rpc("revoke_org_invite", { p_invite_id: id }));
}
/** Also resets their permissions to that role's (the matrix). A team keeps at least one admin. */
export async function setMemberRole(userId: string, role: OrgRole): Promise<Profile> {
  return unwrap(await supabase.rpc("set_member_role", { p_user_id: userId, p_role: role }));
}
/** Signed out of everything at once (the database stops answering them); their past work keeps their name. */
export async function deactivateMember(userId: string): Promise<Profile> {
  return unwrap(await supabase.rpc("deactivate_member", { p_user_id: userId }));
}
export async function reactivateMember(userId: string): Promise<Profile> {
  return unwrap(await supabase.rpc("reactivate_member", { p_user_id: userId }));
}
/** Team admins: what PMs, purchasing and drafters may do. Members' permissions follow at once. */
export async function setRolePermissions(matrix: Org["role_permissions"]): Promise<Org> {
  return unwrap(await supabase.rpc("set_role_permissions", { p_matrix: matrix }));
}
/** Open invites for my email (an existing account joining a team). */
export async function listMyOrgInvites(): Promise<MyOrgInvite[]> {
  return unwrap(await supabase.rpc("my_org_invites"));
}
export async function acceptOrgInvite(id: string): Promise<Profile> {
  return unwrap(await supabase.rpc("accept_org_invite", { p_invite_id: id }));
}

// ---------- takeoff & estimate (Phase 11; private to the vendor company) ----------
export async function listTakeoff(projectId: string): Promise<TakeoffLine[]> {
  return unwrap(await supabase.from("takeoff_lines").select("*").eq("project_id", projectId).order("position").order("created_at"));
}
/** Needs estimate.manage. The line joins my company's takeoff, already checked. */
export async function addTakeoffLine(projectId: string, line: TakeoffLineInput): Promise<TakeoffLine> {
  return unwrap(await supabase.from("takeoff_lines").insert({ ...line, project_id: projectId }).select().single());
}
export async function updateTakeoffLine(id: string, patch: Partial<TakeoffLineInput>): Promise<TakeoffLine> {
  const rows: TakeoffLine[] = unwrap(await supabase.from("takeoff_lines").update(patch).eq("id", id).select());
  if (!rows.length) throw new ApiError("You're not allowed to change the takeoff.", "42501");
  return rows[0]!;
}
/** Its estimate costs go with it. */
export async function deleteTakeoffLine(id: string) {
  unwrap(await supabase.from("takeoff_lines").delete().eq("id", id));
}
/** Adds what the plan reader found in a document to my company's takeoff; `replace` swaps out an earlier import. */
export async function importTakeoff(documentId: string, replace = false): Promise<number> {
  return unwrap(await supabase.rpc("import_takeoff", { p_document_id: documentId, p_replace: replace }));
}
/** Settings (null until first saved) and every cost component. Needs prices.view or estimate.manage to see costs. */
export async function getEstimate(projectId: string): Promise<{ estimate: Estimate | null; components: EstimateComponent[] }> {
  const [estimate, rows] = await Promise.all([
    supabase.from("estimates").select("*").eq("project_id", projectId).maybeSingle(),
    supabase.from("estimate_components").select("*, line:takeoff_lines!inner(project_id)").eq("line.project_id", projectId).order("position"),
  ]);
  const comps = unwrap(rows) as (EstimateComponent & { line?: unknown })[];
  return { estimate: unwrap(estimate), components: comps.map(({ line: _l, ...c }) => c) };
}
/** One save: the settings, and every component (replacing the old ones). */
export async function saveEstimate(projectId: string, settings: EstimateSettings, components: EstimateComponentInput[]): Promise<Estimate> {
  return unwrap(await supabase.rpc("save_estimate", {
    p_project_id: projectId, p_overhead_pct: settings.overhead_pct, p_margin_pct: settings.margin_pct,
    p_labor_rate: settings.labor_rate, p_components: components,
  }));
}

/** Claude drafts the letter, the reasons and the scope for a draft quotation; nothing is saved. Until ANTHROPIC_API_KEY
 *  is set the function answers "isn't switched on yet" (code "function"). */
export async function draftProposalText(proposalId: string): Promise<ProposalDraftText> {
  const { data, error } = await supabase.functions.invoke("draft-proposal", { body: { proposal_id: proposalId } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new ApiError(body?.error ? capital(String(body.error)) : "Couldn't reach the AI writer. Try again.", "function", String(error));
  }
  return data;
}

// ---------- customers by invitation ----------
/** Vendor (proposal.create or project.assign): emails a customer a link to create an account (or accept with theirs). */
export async function inviteCustomer(email: string, name?: string | null, message?: string | null): Promise<CustomerInvite> {
  return unwrap(await supabase.rpc("invite_customer", { p_email: email, p_name: name || null, p_message: message || null }));
}
/** My company's invites not yet accepted or withdrawn. */
export async function listCustomerInvites(): Promise<CustomerInvite[]> {
  return unwrap(await supabase.from("customer_invites").select("*").is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false }));
}
export async function resendCustomerInvite(id: string): Promise<CustomerInvite> {
  return unwrap(await supabase.rpc("resend_customer_invite", { p_invite_id: id }));
}
export async function revokeCustomerInvite(id: string): Promise<CustomerInvite> {
  return unwrap(await supabase.rpc("revoke_customer_invite", { p_invite_id: id }));
}
/** My company's customers (joined from an invite) with their request counts. */
export async function listCustomers(): Promise<OrgCustomer[]> {
  return unwrap(await supabase.rpc("org_customers"));
}
/** The invite link page; null when the link is wrong. Works signed out. */
export async function getCustomerInviteInfo(id: string): Promise<CustomerInviteInfo | null> {
  const rows: CustomerInviteInfo[] = unwrap(await supabase.rpc("customer_invite_info", { p_invite_id: id }));
  return rows[0] ?? null;
}
/** Customer: accept an invite sent to my email (new accounts are linked on sign-up). */
export async function acceptCustomerInvite(id: string) {
  return unwrap(await supabase.rpc("accept_customer_invite", { p_invite_id: id }));
}
export async function listMyCustomerInvites(): Promise<MyCustomerInvite[]> {
  return unwrap(await supabase.rpc("my_customer_invites"));
}
/** Customer: the vendor companies that invited me. */
export async function listMyVendors(): Promise<MyVendor[]> {
  // One org per row (many-to-one); the generated types can't tell.
  return unwrap(await supabase.from("client_vendors").select(`org_id, created_at, org:orgs(${ORG_REF})`).order("created_at")) as unknown as MyVendor[];
}
