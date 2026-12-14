// Mock mode (VITE_MOCK=1): an in-memory stand-in for api.ts, swapped in by vite.config.ts.
// Same exports as api.ts (checked by a test), same status rules as the database RPCs, no network.
// Data lives in localStorage so a reload keeps it; uploaded file bytes live only until the reload.
// Sign in with any seeded email and the code 123456, or pick a persona in the "Mock user" menu.
import {
  ApiError, ROLE_PERMISSIONS, passwordProblem,
  type Bid, type BidData, type BidItem, type BidRequest, type BidRequestWithRefs, type EmailOutboxRow,
  type Profile, type ProfileRef, type Project, type ProjectDetail, type ProjectDocument, type ProjectListItem,
  type ProjectType, type Proposal, type ProposalData, type ProposalWithRefs, type RateCard, type RateCardItem,
  type Role, type SupplierProject,
} from "./api.shared";
export * from "./api.shared";

export const MOCK_CODE = "123456";
/** Every seeded persona starts with this password. */
export const MOCK_PASSWORD = "mock-password-1";
const DB_KEY = "pnb-mock-db";
const USER_KEY = "pnb-mock-user";

type Invite = { bid_request_id: string; supplier_id: string; invited_at: string };
type Db = {
  profiles: Profile[]; projects: Project[]; documents: ProjectDocument[]; rateCards: RateCard[];
  proposals: Proposal[]; bidRequests: BidRequest[]; invites: Invite[]; bids: Bid[]; outbox: EmailOutboxRow[];
  /** user id -> password (mock only; real passwords live in Supabase Auth). */
  passwords: Record<string, string>;
};

// ---------- seed ----------
const ID = {
  admin: "00000000-0000-4000-a000-000000000001",
  client: "00000000-0000-4000-a000-000000000002",
  vendor: "00000000-0000-4000-a000-000000000003",
  supplier: "00000000-0000-4000-a000-000000000004",
  pendingVendor: "00000000-0000-4000-a000-000000000005",
  newClient: "00000000-0000-4000-a000-000000000006",
  project: "00000000-0000-4000-b000-000000000001",
  draft: "00000000-0000-4000-b000-000000000002",
};
const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString();
function person(id: string, role: Role, email: string, full_name: string, company_name: string | null, extra: Partial<Profile> = {}): Profile {
  return {
    id, email, role, full_name, company_name, phone: null, data: {}, onboarded: true, status: "approved",
    permissions: role === "admin" ? [] : ROLE_PERMISSIONS[role], created_at: ago(30), updated_at: ago(30), ...extra,
  };
}
function seed(): Db {
  const lines = [
    { description: "Tempered glass panel 36×72", quantity: 6, unit: "ea", unit_price: 420 },
    { description: "Stainless standoffs", quantity: 24, unit: "ea", unit_price: 18 },
  ];
  return {
    profiles: [
      person(ID.admin, "admin", "admin@mock.test", "Ada Admin", null),
      person(ID.client, "client", "client@mock.test", "Cal Client", "Cal Homes", { phone: "555-0100" }),
      person(ID.vendor, "vendor", "vendor@mock.test", "Vera Vendor", "Vera Glass Co.", { data: { project_types: ["glass", "window"], service_area: "Phoenix" } }),
      person(ID.supplier, "supplier", "supplier@mock.test", "Sam Supplier", "Sam's Glass Supply", { data: { materials: "Tempered glass, hardware" } }),
      person(ID.pendingVendor, "vendor", "newvendor@mock.test", "Nia Newvendor", "Nia Stairs", { status: "pending", permissions: [], created_at: ago(1), data: { project_types: ["stairs"], service_area: "Tempe" } }),
      person(ID.newClient, "client", "newclient@mock.test", "", null, { status: "pending", permissions: [], onboarded: false, created_at: ago(0) }),
    ],
    projects: [
      { id: ID.project, client_id: ID.client, title: "Glass railing, back deck", type: "glass", status: "quoted",
        description: "About 30 ft of frameless glass railing around the deck.", address: "12 Palm St, Phoenix", data: {},
        submitted_at: ago(5), created_at: ago(6), updated_at: ago(3) },
      { id: ID.draft, client_id: ID.client, title: "Kitchen windows", type: "window", status: "draft",
        description: null, address: null, data: {}, submitted_at: null, created_at: ago(1), updated_at: ago(1) },
    ],
    documents: [
      { id: "00000000-0000-4000-c000-000000000001", project_id: ID.project, uploaded_by: ID.client, kind: "required",
        name: "deck-plan.pdf", storage_path: `${ID.project}/deck-plan.pdf`, mime_type: "application/pdf", size_bytes: 482_113,
        extraction_status: "none", extraction_error: null, extracted_data: null, created_at: ago(6) },
    ],
    rateCards: [
      { id: "00000000-0000-4000-d000-000000000001", vendor_id: ID.vendor, name: "Glass 2026", project_type: "glass", currency: "USD",
        items: [{ item: "Tempered glass panel", unit: "sqft", price: 38 }, { item: "Standoff", unit: "ea", price: 18 }],
        is_active: true, created_at: ago(20), updated_at: ago(20) },
    ],
    proposals: [
      { id: "00000000-0000-4000-e000-000000000001", project_id: ID.project, vendor_id: ID.vendor, version_number: 1,
        amount: 2952, currency: "USD", data: { lines, scope: "Supply and install.", terms: "50% deposit." }, valid_until: null,
        status: "sent", decision_note: null, sent_at: ago(3), decided_at: null, created_at: ago(4), updated_at: ago(3) },
    ],
    bidRequests: [
      { id: "00000000-0000-4000-f000-000000000001", project_id: ID.project, vendor_id: ID.vendor, title: "Glass panels for deck railing",
        items: [{ item: "Tempered glass panel 36×72", quantity: 6, unit: "ea" }, { item: "Stainless standoffs", quantity: 24, unit: "ea" }],
        due_date: ago(-7).slice(0, 10), status: "open", created_at: ago(2), updated_at: ago(2) },
    ],
    invites: [{ bid_request_id: "00000000-0000-4000-f000-000000000001", supplier_id: ID.supplier, invited_at: ago(2) }],
    bids: [],
    passwords: Object.fromEntries([ID.admin, ID.client, ID.vendor, ID.supplier, ID.pendingVendor].map((id) => [id, MOCK_PASSWORD])),
    outbox: [
      { id: 1, to_email: "admin@mock.test", template: "user_awaiting_approval", payload: {}, status: "sent", attempts: 1, last_error: null, created_at: ago(1), sent_at: ago(1) },
      { id: 2, to_email: "client@mock.test", template: "proposal_received", payload: {}, status: "failed", attempts: 2, last_error: "resend 403: you can only send testing emails to your own address", created_at: ago(3), sent_at: null },
    ],
  };
}

// ---------- state ----------
function load(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Db;
      return { ...saved, passwords: saved.passwords ?? {} }; // data saved before passwords existed
    }
  } catch { /* fall through */ }
  return seed();
}
let db: Db = load();
const blobs = new Map<string, Blob>();
let meId: string | null = (typeof localStorage !== "undefined" && localStorage.getItem(USER_KEY)) || null;
const listeners = new Set<(signedIn: boolean) => void>();
let pendingSignUp: { email: string; role: Exclude<Role, "admin">; fullName?: string } | null = null;

function save() {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch { /* storage full or blocked: keep in memory */ }
}
function setMe(id: string | null) {
  meId = id;
  try { if (id) localStorage.setItem(USER_KEY, id); else localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
  listeners.forEach((cb) => cb(!!id));
}
const clone = <T>(v: T): T => structuredClone(v);
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const tick = () => new Promise((r) => setTimeout(r, 120)); // feels like a network call

// ---------- mock-only helpers (DevUserMenu) ----------
export function mockPersonas(): Pick<Profile, "id" | "email" | "role" | "status" | "full_name" | "company_name">[] {
  return db.profiles.map(({ id, email, role, status, full_name, company_name }) => ({ id, email, role, status, full_name, company_name }));
}
export const mockCurrentUserId = () => meId;
export function mockSignInAs(id: string | null) { setMe(id); }
export function mockReset() {
  db = seed();
  blobs.clear();
  save();
  setMe(null);
}

// ---------- guards (the database's job in real mode) ----------
const fail = (message: string, code: string): never => { throw new ApiError(message, code); };
const NOT_FOUND = (what: string) => new ApiError(`${what} not found`, "P0002");
function me(): Profile {
  const p = db.profiles.find((x) => x.id === meId);
  if (!p) throw new ApiError("You're signed out. Sign in again.", "not_signed_in");
  return p;
}
const isAdmin = (p: Profile) => p.role === "admin" && p.status === "approved";
const hasPerm = (p: Profile, perm: string) => p.status === "approved" && (p.role === "admin" || p.permissions.includes(perm));
function need(perm: string) {
  const p = me();
  if (!hasPerm(p, perm)) fail("You're not allowed to do that. If your account is new, an admin may still need to approve it.", "42501");
  return p;
}
function admin() {
  const p = me();
  if (!isAdmin(p)) fail("Admins only", "42501");
  return p;
}
const ref = (id: string): ProfileRef | null => {
  const p = db.profiles.find((x) => x.id === id);
  return p ? { id: p.id, full_name: p.full_name, company_name: p.company_name } : null;
};
function email(to: string | undefined, template: string, payload: Record<string, unknown> = {}) {
  if (!to) return;
  const id = db.outbox.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  // Mock "sends" instantly so the outbox looks like production after the webhook ran.
  db.outbox.push({ id, to_email: to, template, payload, status: "sent", attempts: 1, last_error: null, created_at: now(), sent_at: now() });
}
const emailOf = (id: string) => db.profiles.find((p) => p.id === id)?.email;
const admins = () => db.profiles.filter((p) => p.role === "admin" && p.status === "approved");

function canSeeProject(p: Profile, pr: Project) {
  if (isAdmin(p) || pr.client_id === p.id) return true;
  return p.role === "vendor" && p.status === "approved" && pr.status !== "draft";
}
function canSeeProposal(p: Profile, x: Proposal) {
  if (isAdmin(p) || x.vendor_id === p.id) return true;
  const pr = db.projects.find((y) => y.id === x.project_id);
  return !!pr && pr.client_id === p.id && x.status !== "draft";
}
const invited = (brId: string, supplierId: string) => db.invites.some((i) => i.bid_request_id === brId && i.supplier_id === supplierId);
function canSeeBidRequest(p: Profile, br: BidRequest) {
  return isAdmin(p) || br.vendor_id === p.id || invited(br.id, p.id);
}
function project(id: string) {
  const pr = db.projects.find((x) => x.id === id);
  if (!pr || !canSeeProject(me(), pr)) throw NOT_FOUND("project");
  return pr;
}
function ownDraftProject(id: string) {
  const pr = db.projects.find((x) => x.id === id);
  if (!pr || pr.client_id !== me().id) throw NOT_FOUND("project");
  if (pr.status !== "draft") fail("Only draft projects can be changed", "22023");
  return pr;
}
const live = (projectId: string) => db.proposals.some((x) => x.project_id === projectId && (x.status === "sent" || x.status === "revision_requested"));
function done<T>(v: T): T { save(); return clone(v); }

// ---------- auth & onboarding ----------
export async function sendEmailCode(addr: string, signUp?: { role: Exclude<Role, "admin">; fullName?: string }) {
  await tick();
  const exists = db.profiles.some((p) => p.email.toLowerCase() === addr.toLowerCase());
  if (!exists && !signUp) throw new ApiError("There's no account with this email yet. Sign up first.", "otp_disabled");
  pendingSignUp = !exists && signUp ? { email: addr, ...signUp } : null;
}
export async function verifyEmailCode(addr: string, code: string) {
  await tick();
  if (code !== MOCK_CODE) throw new ApiError(`That code is wrong or has expired. (Mock mode: the code is ${MOCK_CODE}.)`, "otp_expired");
  let p = db.profiles.find((x) => x.email.toLowerCase() === addr.toLowerCase());
  if (!p && pendingSignUp?.email === addr) {
    p = { ...person(uuid(), pendingSignUp.role, addr, pendingSignUp.fullName ?? "", null), status: "pending", permissions: [], onboarded: false, created_at: now() };
    db.profiles.push(p);
    save();
  }
  if (!p) throw new ApiError("There's no account with this email yet. Sign up first.", "otp_disabled");
  pendingSignUp = null;
  setMe(p.id);
  return { user: { id: p.id, email: p.email }, session: { user: { id: p.id } } };
}
export async function signIn(addr: string, password: string) {
  await tick();
  const p = db.profiles.find((x) => x.email.toLowerCase() === addr.toLowerCase());
  if (!p || db.passwords[p.id] !== password) throw new ApiError("Wrong email or password. No password yet? Use “Email code”, then set one from your account menu.", "invalid_credentials");
  setMe(p.id);
  return { user: { id: p.id, email: p.email }, session: { user: { id: p.id } } };
}
/** Mock can't send email: nothing happens (like Supabase, it never reveals whether the account exists). */
export async function requestPasswordReset(_email: string) {
  await tick();
}
export async function updatePassword(password: string) {
  await tick();
  const p = me();
  const problem = passwordProblem(password);
  if (problem) throw new ApiError(problem, "weak_password");
  if (db.passwords[p.id] === password) throw new ApiError("That's already your password. Choose a new one.", "same_password");
  db.passwords[p.id] = password;
  save();
}
export async function signOut() { setMe(null); return { error: null }; }
export function onAuthChange(cb: (signedIn: boolean) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
export async function getMyProfile(): Promise<Profile | null> {
  const p = db.profiles.find((x) => x.id === meId);
  return p ? clone(p) : null;
}
export async function completeOnboarding(fields: { full_name: string; company_name?: string; phone?: string; data?: Record<string, unknown> }): Promise<Profile> {
  await tick();
  const p = me();
  const first = !p.onboarded;
  Object.assign(p, fields, { onboarded: true, updated_at: now() });
  if (first && p.status === "pending") admins().forEach((a) => email(a.email, "user_awaiting_approval", { role: p.role, name: p.full_name, email: p.email }));
  return done(p);
}

// ---------- admin ----------
export async function listUsers(filter?: { status?: Profile["status"]; role?: Role }): Promise<Profile[]> {
  await tick(); admin();
  return clone(db.profiles.filter((p) => (!filter?.status || p.status === filter.status) && (!filter?.role || p.role === filter.role))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)));
}
function user(id: string) {
  const u = db.profiles.find((p) => p.id === id);
  if (!u) throw NOT_FOUND("user");
  return u;
}
export async function approveUser(userId: string, permissions?: string[]): Promise<Profile> {
  await tick(); admin();
  const u = user(userId);
  if (u.status !== "pending") fail("Only pending users can be approved", "22023");
  Object.assign(u, { status: "approved", permissions: permissions ?? (u.role === "admin" ? [] : ROLE_PERMISSIONS[u.role]), updated_at: now() });
  email(u.email, "account_approved");
  return done(u);
}
export async function suspendUser(userId: string): Promise<Profile> {
  await tick();
  if (admin().id === userId) fail("You can't suspend yourself", "22023");
  const u = user(userId);
  Object.assign(u, { status: "suspended", updated_at: now() });
  email(u.email, "account_suspended");
  return done(u);
}
export async function reactivateUser(userId: string): Promise<Profile> {
  await tick(); admin();
  const u = user(userId);
  if (u.status !== "suspended") fail("Only suspended users can be reactivated", "22023");
  Object.assign(u, { status: "approved", updated_at: now() });
  return done(u);
}
export async function setUserPermissions(userId: string, permissions: string[]): Promise<Profile> {
  await tick(); admin();
  const u = user(userId);
  u.permissions = [...new Set(permissions)];
  return done(u);
}
export async function setUserRole(userId: string, role: Exclude<Role, "admin">): Promise<Profile> {
  await tick(); admin();
  const u = user(userId);
  Object.assign(u, { role, permissions: ROLE_PERMISSIONS[role], updated_at: now() });
  return done(u);
}
export async function listEmailOutbox(limit = 200): Promise<EmailOutboxRow[]> {
  await tick(); admin();
  return clone([...db.outbox].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit));
}
export async function retryFailedEmails(): Promise<number> {
  await tick(); admin();
  const failed = db.outbox.filter((r) => r.status === "failed");
  failed.forEach((r) => Object.assign(r, { status: "pending", attempts: 0 }));
  save();
  return failed.length;
}
export async function sendQueuedEmails(): Promise<{ claimed: number; sent: number }> {
  await tick(); admin();
  const queued = db.outbox.filter((r) => r.status === "pending");
  queued.forEach((r) => Object.assign(r, { status: "sent", attempts: r.attempts + 1, last_error: null, sent_at: now() }));
  save();
  return { claimed: queued.length, sent: queued.length };
}

// ---------- projects ----------
export async function listProjects(status?: Project["status"]): Promise<ProjectListItem[]> {
  await tick();
  const p = me();
  return clone(db.projects.filter((pr) => canSeeProject(p, pr) && (!status || pr.status === status))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((pr) => ({
      ...pr,
      client: ref(pr.client_id),
      proposals: db.proposals.filter((x) => x.project_id === pr.id && canSeeProposal(p, x))
        .map(({ id, vendor_id, status: s, version_number, amount, currency }) => ({ id, vendor_id, status: s, version_number, amount, currency })),
      project_documents: db.documents.filter((d) => d.project_id === pr.id).map((d) => ({ id: d.id })),
    })));
}
export async function getProject(id: string): Promise<ProjectDetail> {
  await tick();
  const p = me();
  const pr = project(id);
  const c = db.profiles.find((x) => x.id === pr.client_id);
  return clone({
    ...pr,
    client: c ? { id: c.id, full_name: c.full_name, company_name: c.company_name, email: c.email, phone: c.phone } : null,
    project_documents: db.documents.filter((d) => d.project_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at)),
    proposals: db.proposals.filter((x) => x.project_id === id && canSeeProposal(p, x))
      .sort((a, b) => b.version_number - a.version_number)
      .map((x) => ({ ...x, vendor: ref(x.vendor_id) })),
  });
}
export async function createProject(input: { title: string; type: ProjectType; description?: string; address?: string; data?: Record<string, unknown> }): Promise<Project> {
  await tick();
  const p = me();
  if (p.role !== "client" && !isAdmin(p)) fail("Only clients can create projects", "42501");
  const pr: Project = { id: uuid(), client_id: p.id, status: "draft", description: null, address: null, data: {}, submitted_at: null, created_at: now(), updated_at: now(), ...input };
  db.projects.push(pr);
  return done(pr);
}
export async function updateDraftProject(id: string, patch: Partial<Pick<Project, "title" | "type" | "description" | "address" | "data">>): Promise<Project> {
  await tick();
  const pr = ownDraftProject(id);
  Object.assign(pr, patch, { updated_at: now() });
  return done(pr);
}
export async function deleteDraftProject(id: string) {
  await tick();
  ownDraftProject(id);
  db.documents.filter((d) => d.project_id === id).forEach((d) => blobs.delete(d.storage_path));
  db.documents = db.documents.filter((d) => d.project_id !== id);
  db.projects = db.projects.filter((x) => x.id !== id);
  save();
}
export async function uploadDocument(projectId: string, file: File, kind: "required" | "optional" = "optional"): Promise<ProjectDocument> {
  await tick();
  const pr = ownDraftProject(projectId);
  const path = `${pr.id}/${uuid()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
  blobs.set(path, file);
  const d: ProjectDocument = {
    id: uuid(), project_id: pr.id, uploaded_by: me().id, kind, name: file.name, storage_path: path, mime_type: file.type, size_bytes: file.size,
    extraction_status: "none", extraction_error: null, extracted_data: null, created_at: now(),
  };
  db.documents.push(d);
  return done(d);
}
export async function deleteDocument(doc: Pick<ProjectDocument, "id" | "storage_path">) {
  await tick();
  const d = db.documents.find((x) => x.id === doc.id);
  if (!d) throw NOT_FOUND("document");
  ownDraftProject(d.project_id);
  blobs.delete(d.storage_path);
  db.documents = db.documents.filter((x) => x.id !== d.id);
  save();
}
function supplierSees(p: Profile, projectId: string) {
  return db.bidRequests.some((br) => br.project_id === projectId && invited(br.id, p.id));
}
export async function listProjectDocuments(projectId: string): Promise<ProjectDocument[]> {
  await tick();
  const p = me();
  const pr = db.projects.find((x) => x.id === projectId);
  if (!pr || !(canSeeProject(p, pr) || supplierSees(p, projectId))) return [];
  return clone(db.documents.filter((d) => d.project_id === projectId).sort((a, b) => a.created_at.localeCompare(b.created_at)));
}
export async function supplierProjects(): Promise<SupplierProject[]> {
  await tick();
  const p = me();
  return db.projects.filter((pr) => supplierSees(p, pr.id))
    .map(({ id, title, type, address, description }) => ({ id, title, type, address, description }));
}
export async function getDocument(id: string): Promise<ProjectDocument> {
  await tick();
  const d = db.documents.find((x) => x.id === id);
  if (!d) throw NOT_FOUND("document");
  project(d.project_id);
  return clone(d);
}
export async function getDocumentUrl(storagePath: string): Promise<string> {
  await tick();
  const b = blobs.get(storagePath);
  if (b) return URL.createObjectURL(b);
  // Seeded files (or uploads from before a reload) have no bytes: show a stand-in page.
  const name = storagePath.split("/").pop() ?? "file";
  return URL.createObjectURL(new Blob([`Mock mode: "${name}" has no stored bytes. Uploads open here until you reload.`], { type: "text/plain" }));
}
export async function submitProject(id: string): Promise<Project> {
  await tick();
  const pr = db.projects.find((x) => x.id === id);
  if (!pr || pr.client_id !== me().id) throw NOT_FOUND("project");
  need("project.submit");
  if (pr.status !== "draft") fail("Only draft projects can be submitted", "22023");
  if (!db.documents.some((d) => d.project_id === id)) fail("Upload at least one plan document first", "22023");
  Object.assign(pr, { status: "submitted", submitted_at: now(), updated_at: now() });
  db.profiles.filter((v) => v.role === "vendor" && v.status === "approved")
    .forEach((v) => email(v.email, "project_submitted", { title: pr.title, type: pr.type, project_id: pr.id }));
  return done(pr);
}
export async function closeProject(id: string): Promise<Project> {
  await tick();
  const p = me();
  const pr = db.projects.find((x) => x.id === id);
  if (!pr || (pr.client_id !== p.id && !isAdmin(p))) throw NOT_FOUND("project");
  if (pr.status === "accepted" || pr.status === "closed") fail(`Project is already ${pr.status}`, "22023");
  pr.status = "closed";
  const touched = db.proposals.filter((x) => x.project_id === id && ["draft", "sent", "revision_requested"].includes(x.status));
  touched.forEach((x) => { x.status = "withdrawn"; });
  new Set(touched.filter((x) => x.sent_at).map((x) => x.vendor_id))
    .forEach((v) => email(emailOf(v), "project_closed", { title: pr.title, project_id: pr.id }));
  return done(pr);
}
/** AI extraction is Later; mock mode never reads plans. */
export async function extractPlan(): Promise<{ status: string; document_id?: string }> {
  throw new ApiError("Plan reading isn't available yet.", "function");
}

// ---------- rate cards ----------
export async function listRateCards(): Promise<RateCard[]> {
  await tick();
  const p = me();
  return clone(db.rateCards.filter((c) => c.vendor_id === p.id).sort((a, b) => a.name.localeCompare(b.name)));
}
export async function saveRateCard(card: Partial<RateCard> & { name: string; items: RateCardItem[] }): Promise<RateCard> {
  await tick();
  const p = need("ratecard.manage");
  const { id, vendor_id: _v, created_at: _c, updated_at: _u, ...fields } = card;
  if (id) {
    const c = db.rateCards.find((x) => x.id === id && x.vendor_id === p.id);
    if (!c) throw NOT_FOUND("rate card");
    Object.assign(c, fields, { updated_at: now() });
    return done(c);
  }
  const c: RateCard = { id: uuid(), vendor_id: p.id, project_type: null, currency: "USD", is_active: true, created_at: now(), updated_at: now(), ...fields };
  db.rateCards.push(c);
  return done(c);
}
export async function deleteRateCard(id: string) {
  await tick();
  const p = me();
  db.rateCards = db.rateCards.filter((c) => !(c.id === id && c.vendor_id === p.id));
  save();
}

// ---------- proposals ----------
function withRefs(x: Proposal): ProposalWithRefs {
  const pr = db.projects.find((y) => y.id === x.project_id);
  return { ...x, vendor: ref(x.vendor_id), project: pr ? { id: pr.id, title: pr.title, type: pr.type, status: pr.status, client_id: pr.client_id } : null };
}
function ownProposal(id: string) {
  const x = db.proposals.find((y) => y.id === id);
  if (!x || x.vendor_id !== me().id) throw NOT_FOUND("proposal");
  return x;
}
export async function listProposals(projectId?: string): Promise<ProposalWithRefs[]> {
  await tick();
  const p = me();
  return clone(db.proposals.filter((x) => canSeeProposal(p, x) && (!projectId || x.project_id === projectId))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).map(withRefs));
}
export async function getProposal(id: string): Promise<ProposalWithRefs> {
  await tick();
  const x = db.proposals.find((y) => y.id === id);
  if (!x || !canSeeProposal(me(), x)) throw NOT_FOUND("proposal");
  return clone(withRefs(x));
}
export async function createProposal(input: { project_id: string; amount?: number | null; currency?: string; data?: ProposalData; valid_until?: string | null }): Promise<Proposal> {
  await tick();
  const p = need("proposal.create");
  const pr = project(input.project_id);
  if (pr.status !== "submitted" && pr.status !== "quoted") fail(`Project is ${pr.status} and no longer takes proposals`, "22023");
  const mine = db.proposals.filter((x) => x.project_id === pr.id && x.vendor_id === p.id);
  const x: Proposal = {
    ...input, id: uuid(), vendor_id: p.id, version_number: mine.reduce((m, y) => Math.max(m, y.version_number), 0) + 1,
    status: "draft", decision_note: null, sent_at: null, decided_at: null,
    created_at: now(), updated_at: now(),
    amount: input.amount ?? null, currency: input.currency ?? "USD", data: input.data ?? {}, valid_until: input.valid_until ?? null,
  };
  db.proposals.push(x);
  return done(x);
}
export async function updateDraftProposal(id: string, patch: Partial<Pick<Proposal, "amount" | "currency" | "data" | "valid_until">>): Promise<Proposal> {
  await tick();
  const x = ownProposal(id);
  if (x.status !== "draft") fail("Sent proposals can't be changed. Create a new version.", "22023");
  Object.assign(x, patch, { updated_at: now() });
  return done(x);
}
export async function deleteDraftProposal(id: string) {
  await tick();
  const x = ownProposal(id);
  if (x.status !== "draft") fail("Only drafts can be deleted", "22023");
  db.proposals = db.proposals.filter((y) => y.id !== id);
  save();
}
export async function sendProposal(id: string): Promise<Proposal> {
  await tick();
  const x = ownProposal(id);
  need("proposal.create");
  if (x.status !== "draft") fail("Only draft proposals can be sent", "22023");
  if (x.amount == null) fail("Set an amount before sending", "22023");
  const pr = db.projects.find((y) => y.id === x.project_id)!;
  if (pr.status !== "submitted" && pr.status !== "quoted") fail(`Project is ${pr.status} and no longer takes proposals`, "22023");
  db.proposals.filter((y) => y.project_id === pr.id && y.vendor_id === x.vendor_id && (y.status === "sent" || y.status === "revision_requested"))
    .forEach((y) => { y.status = "superseded"; });
  Object.assign(x, { status: "sent", sent_at: now() });
  if (pr.status === "submitted") pr.status = "quoted";
  email(emailOf(pr.client_id), "proposal_received", { title: pr.title, version: x.version_number, amount: x.amount, currency: x.currency, project_id: pr.id });
  return done(x);
}
export async function withdrawProposal(id: string): Promise<Proposal> {
  await tick();
  const x = ownProposal(id);
  need("proposal.create");
  if (x.status !== "sent" && x.status !== "revision_requested") fail(`Only sent proposals can be withdrawn (this one is ${x.status})`, "22023");
  const pr = db.projects.find((y) => y.id === x.project_id)!;
  if (pr.status !== "submitted" && pr.status !== "quoted") fail(`Project is already ${pr.status}`, "22023");
  Object.assign(x, { status: "withdrawn", decided_at: now() });
  if (!live(pr.id) && pr.status === "quoted") pr.status = "submitted";
  email(emailOf(pr.client_id), "proposal_withdrawn", { title: pr.title, version: x.version_number, project_id: pr.id });
  return done(x);
}
export async function decideProposal(id: string, decision: "accepted" | "rejected" | "revision_requested", note?: string): Promise<Proposal> {
  await tick();
  const x = db.proposals.find((y) => y.id === id);
  const pr = x && db.projects.find((y) => y.id === x.project_id);
  if (!x || !pr || pr.client_id !== me().id) throw NOT_FOUND("proposal");
  if (x.status !== "sent") fail(`This proposal is ${x.status} and cannot be decided`, "22023");
  if (pr.status !== "submitted" && pr.status !== "quoted") fail(`Project is already ${pr.status}`, "22023");
  Object.assign(x, { status: decision, decided_at: now(), decision_note: note?.trim() || null });
  const payload = { title: pr.title, version: x.version_number, project_id: pr.id, note: x.decision_note };
  if (decision === "accepted") {
    pr.status = "accepted";
    db.proposals.filter((y) => y.project_id === pr.id && y.id !== x.id && (y.status === "sent" || y.status === "revision_requested")).forEach((y) => {
      Object.assign(y, { status: "rejected", decided_at: now() });
      email(emailOf(y.vendor_id), "proposal_rejected", { ...payload, version: y.version_number, note: null });
    });
    email(emailOf(x.vendor_id), "proposal_accepted", payload);
  } else {
    email(emailOf(x.vendor_id), decision === "rejected" ? "proposal_rejected" : "revision_requested", payload);
  }
  return done(x);
}

// ---------- bid requests & bids ----------
export async function listSuppliers(): Promise<Profile[]> {
  await tick();
  me();
  return clone(db.profiles.filter((p) => p.role === "supplier" && p.status === "approved")
    .sort((a, b) => (a.company_name ?? "").localeCompare(b.company_name ?? "")));
}
function brWithRefs(p: Profile, br: BidRequest): BidRequestWithRefs {
  const pr = db.projects.find((y) => y.id === br.project_id);
  const own = isAdmin(p) || br.vendor_id === p.id;
  return {
    ...br,
    project: pr ? { id: pr.id, title: pr.title, type: pr.type } : null,
    vendor: ref(br.vendor_id),
    bids: db.bids.filter((b) => b.bid_request_id === br.id && (own || b.supplier_id === p.id))
      .sort((a, b) => b.version_number - a.version_number).map((b) => ({ ...b, supplier: ref(b.supplier_id) })),
    bid_request_suppliers: db.invites.filter((i) => i.bid_request_id === br.id && (own || i.supplier_id === p.id))
      .map((i) => ({ supplier_id: i.supplier_id, invited_at: i.invited_at, supplier: ref(i.supplier_id) })),
  };
}
function invite(br: BidRequest, supplierIds: string[]) {
  for (const s of supplierIds) {
    const sup = db.profiles.find((p) => p.id === s && p.role === "supplier" && p.status === "approved");
    if (!sup) fail("That supplier can't be invited", "22023");
    if (invited(br.id, s)) continue;
    db.invites.push({ bid_request_id: br.id, supplier_id: s, invited_at: now() });
    email(sup!.email, "bid_request_invited", { title: br.title, due_date: br.due_date, bid_request_id: br.id });
  }
}
export async function createBidRequest(input: { project_id: string; title: string; items: BidItem[]; due_date?: string | null; supplier_ids: string[] }): Promise<BidRequest> {
  await tick();
  const p = need("bid_request.create");
  project(input.project_id);
  if (!input.items.length) fail("Add at least one item", "22023");
  if (!input.supplier_ids.length) fail("Invite at least one supplier", "22023");
  const br: BidRequest = { id: uuid(), project_id: input.project_id, vendor_id: p.id, title: input.title, items: input.items,
    due_date: input.due_date || null, status: "open", created_at: now(), updated_at: now() };
  db.bidRequests.push(br);
  invite(br, input.supplier_ids);
  return done(br);
}
function ownBidRequest(id: string) {
  const br = db.bidRequests.find((x) => x.id === id);
  if (!br || br.vendor_id !== me().id) throw NOT_FOUND("bid request");
  return br;
}
export async function inviteSuppliers(bidRequestId: string, supplierIds: string[]) {
  await tick();
  const br = ownBidRequest(bidRequestId);
  if (br.status !== "open") fail(`Bid request is ${br.status}`, "22023");
  invite(br, supplierIds);
  save();
}
export async function listBidRequests(projectId?: string): Promise<BidRequestWithRefs[]> {
  await tick();
  const p = me();
  return clone(db.bidRequests.filter((br) => canSeeBidRequest(p, br) && (!projectId || br.project_id === projectId))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).map((br) => brWithRefs(p, br)));
}
export async function getBidRequest(id: string): Promise<BidRequestWithRefs> {
  await tick();
  const p = me();
  const br = db.bidRequests.find((x) => x.id === id);
  if (!br || !canSeeBidRequest(p, br)) throw NOT_FOUND("bid request");
  return clone(brWithRefs(p, br));
}
export async function submitBid(input: { bid_request_id: string; amount: number; currency?: string; data?: BidData; notes?: string | null }): Promise<Bid> {
  await tick();
  const p = need("bid.submit");
  const br = db.bidRequests.find((x) => x.id === input.bid_request_id);
  if (!br || !invited(br.id, p.id)) throw NOT_FOUND("bid request");
  if (br.status !== "open") fail(`Bid request is ${br.status}`, "22023");
  const mine = db.bids.filter((b) => b.bid_request_id === br.id && b.supplier_id === p.id);
  mine.filter((b) => b.status === "submitted").forEach((b) => { b.status = "superseded"; });
  const b: Bid = { ...input, id: uuid(), supplier_id: p.id, version_number: mine.length + 1, status: "submitted", created_at: now(),
    currency: input.currency ?? "USD", data: input.data ?? {}, notes: input.notes ?? null };
  db.bids.push(b);
  email(emailOf(br.vendor_id), "bid_received", { title: br.title, version: b.version_number, amount: b.amount, currency: b.currency, bid_request_id: br.id });
  return done(b);
}
export async function awardBid(bidId: string): Promise<Bid> {
  await tick();
  const b = db.bids.find((x) => x.id === bidId);
  const br = b && db.bidRequests.find((x) => x.id === b.bid_request_id);
  if (!b || !br || br.vendor_id !== me().id) throw NOT_FOUND("bid");
  if (br.status !== "open") fail(`Bid request is ${br.status}`, "22023");
  if (b.status !== "submitted") fail(`Bid is ${b.status} and cannot be awarded`, "22023");
  b.status = "accepted";
  br.status = "awarded";
  email(emailOf(b.supplier_id), "bid_awarded", { title: br.title, bid_request_id: br.id });
  db.bids.filter((x) => x.bid_request_id === br.id && x.id !== b.id && x.status === "submitted").forEach((x) => {
    x.status = "rejected";
    email(emailOf(x.supplier_id), "bid_rejected", { title: br.title, bid_request_id: br.id });
  });
  return done(b);
}
export async function closeBidRequest(id: string): Promise<BidRequest> {
  await tick();
  const br = ownBidRequest(id);
  if (br.status !== "open") fail(`Bid request is already ${br.status}`, "22023");
  br.status = "closed";
  db.invites.filter((i) => i.bid_request_id === id).forEach((i) => email(emailOf(i.supplier_id), "bid_request_closed", { title: br.title, bid_request_id: id }));
  return done(br);
}
