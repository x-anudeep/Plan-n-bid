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
  type MyOrgInvite, type Org, type OrgInvite, type OrgProfile, type OrgRole, type TeamMember, ORG_ROLES, rolePerms,
  type ProjectVendor, type ProjectMessage, type Restricted, type OrgRef, type AdminOrg,
  type TakeoffLine, type TakeoffLineInput, type TakeoffCategory, type Estimate, type EstimateComponent, type EstimateComponentInput,
  type EstimateSettings, type ExtractedItem, TAKEOFF_CATEGORIES, COST_KINDS,
  type CustomerInvite, type CustomerInviteInfo, type MyCustomerInvite, type MyVendor, type OrgCustomer, type ProposalDraftText,
} from "./api.shared";
export * from "./api.shared";

export const MOCK_CODE = "123456";
/** Every seeded persona starts with this password. */
export const MOCK_PASSWORD = "mock-password-1";
const DB_KEY = "pnb-mock-db-v4"; // v4: takeoff, customer invites (older saved data is ignored)
const USER_KEY = "pnb-mock-user";

type Invite = { bid_request_id: string; supplier_id: string; invited_at: string };
type Db = {
  profiles: Profile[]; projects: Project[]; documents: ProjectDocument[]; rateCards: RateCard[];
  proposals: Proposal[]; bidRequests: BidRequest[]; invites: Invite[]; bids: Bid[]; outbox: EmailOutboxRow[];
  orgs: Org[]; orgInvites: OrgInvite[];
  projectVendors: ProjectVendor[]; messages: ProjectMessage[];
  takeoff: TakeoffLine[]; estimates: Estimate[]; components: EstimateComponent[];
  customerInvites: CustomerInvite[]; clientVendors: { client_id: string; org_id: string; invite_id: string | null; created_at: string }[];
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
  pm: "00000000-0000-4000-a000-000000000007",
  org: "00000000-0000-4000-9000-000000000001",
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
      person(ID.vendor, "vendor", "vendor@mock.test", "Vera Vendor", "Vera Glass Co.", { org_id: ID.org, org_role: "admin", data: { project_types: ["glass", "window"], service_area: "Phoenix" } }),
      person(ID.pm, "vendor", "pm@mock.test", "Paul Pm", "Vera Glass Co.", { org_id: ID.org, org_role: "pm", permissions: rolePerms(null, "pm") }),
      person(ID.supplier, "supplier", "supplier@mock.test", "Sam Supplier", "Sam's Glass Supply", { data: { materials: "Tempered glass, hardware" } }),
      person(ID.pendingVendor, "vendor", "newvendor@mock.test", "Nia Newvendor", "Nia Stairs", { status: "pending", permissions: [], created_at: ago(1), data: { project_types: ["stairs"], service_area: "Tempe" } }),
      person(ID.newClient, "client", "newclient@mock.test", "", null, { status: "pending", permissions: [], onboarded: false, created_at: ago(0) }),
    ],
    projects: [
      { id: ID.project, client_id: ID.client, org_id: ID.org, title: "Glass railing, back deck", type: "glass", status: "quoted",
        description: "About 30 ft of frameless glass railing around the deck.", address: "12 Palm St, Phoenix", data: {},
        due_date: ago(-10).slice(0, 10), scope: ["Glass railings"], restricted: "no",
        submitted_at: ago(5), created_at: ago(6), updated_at: ago(3) },
      { id: ID.draft, client_id: ID.client, org_id: ID.org, title: "Kitchen windows", type: "window", status: "draft",
        description: null, address: null, data: {}, due_date: null, scope: ["Windows"], restricted: "no",
        submitted_at: null, created_at: ago(1), updated_at: ago(1) },
    ],
    documents: [
      { id: "00000000-0000-4000-c000-000000000001", project_id: ID.project, uploaded_by: ID.client, kind: "required",
        name: "deck-plan.pdf", storage_path: `${ID.project}/deck-plan.pdf`, mime_type: "application/pdf", size_bytes: 482_113,
        extraction_status: "none", extraction_error: null, extracted_data: null, created_at: ago(6) },
    ],
    rateCards: [
      { id: "00000000-0000-4000-d000-000000000001", vendor_id: ID.vendor, org_id: ID.org, name: "Glass 2026", project_type: "glass", currency: "USD",
        items: [{ item: "Tempered glass panel", unit: "sqft", price: 38 }, { item: "Standoff", unit: "ea", price: 18 }],
        is_active: true, created_at: ago(20), updated_at: ago(20) },
    ],
    proposals: [
      { id: "00000000-0000-4000-e000-000000000001", project_id: ID.project, vendor_id: ID.vendor, org_id: ID.org, version_number: 1,
        amount: 2952, currency: "USD", data: { lines, scope: "Supply and install.", terms: "50% deposit." }, valid_until: null,
        status: "sent", decision_note: null, sent_at: ago(3), decided_at: null, created_at: ago(4), updated_at: ago(3) },
    ],
    bidRequests: [
      { id: "00000000-0000-4000-f000-000000000001", project_id: ID.project, vendor_id: ID.vendor, org_id: ID.org, title: "Glass panels for deck railing",
        items: [{ item: "Tempered glass panel 36×72", quantity: 6, unit: "ea" }, { item: "Stainless standoffs", quantity: 24, unit: "ea" }],
        due_date: ago(-7).slice(0, 10), status: "open", created_at: ago(2), updated_at: ago(2) },
    ],
    invites: [{ bid_request_id: "00000000-0000-4000-f000-000000000001", supplier_id: ID.supplier, invited_at: ago(2) }],
    bids: [],
    passwords: Object.fromEntries([ID.admin, ID.client, ID.vendor, ID.pm, ID.supplier, ID.pendingVendor].map((id) => [id, MOCK_PASSWORD])),
    orgs: [{
      id: ID.org, name: "Vera Glass Co.", city: "Phoenix, Arizona", role_permissions: {}, created_at: ago(30), updated_at: ago(30),
      profile: {
        about: "Vera Glass Co. supplies and installs windows, doors and glass across the Phoenix metro. One team takes your job from quotation to the last installed unit.",
        stats: [{ value: "1,200+", label: "openings installed" }, { value: "96%", label: "on the promised date" }, { value: "18", label: "years in business" }],
        certifications: ["AAMA certified installers", "Licensed and insured"],
        products: ["Aluminum and vinyl windows", "Storefront and entrances", "Interior doors and hardware", "Glass railings"],
        differentiators: [{ title: "One contact", text: "Your estimator stays your contact until the job is done." }],
        projects: [{ name: "Desert Ridge Clinic", year: "2025", scope: "62 windows, storefront, 41 doors" }],
        warranty: "2 years on installation, plus the manufacturer's warranty.",
      },
    }],
    orgInvites: [],
    projectVendors: [{ project_id: ID.project, org_id: ID.org, status: "accepted", estimator_id: ID.pm, expected_by: ago(-2).slice(0, 10),
      reason: null, decided_by: ID.vendor, decided_at: ago(5) }],
    messages: [
      { id: "00000000-0000-4000-9100-000000000001", project_id: ID.project, org_id: ID.org, author_id: ID.pm, from_client: false, kind: "message",
        body: "Is the gate at the top of the deck stairs in our scope, or by others?", created_at: ago(4) },
      { id: "00000000-0000-4000-9100-000000000002", project_id: ID.project, org_id: ID.org, author_id: ID.client, from_client: true, kind: "message",
        body: "Yours, please. Same glass as the railing.", created_at: ago(4) },
    ],
    takeoff: [], estimates: [], components: [],
    customerInvites: [],
    clientVendors: [{ client_id: ID.client, org_id: ID.org, invite_id: null, created_at: ago(7) }],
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
      return { ...saved, passwords: saved.passwords ?? {}, orgs: saved.orgs ?? [], orgInvites: saved.orgInvites ?? [],
        projectVendors: saved.projectVendors ?? [], messages: saved.messages ?? [],
        takeoff: saved.takeoff ?? [], estimates: saved.estimates ?? [], components: saved.components ?? [],
        customerInvites: saved.customerInvites ?? [], clientVendors: saved.clientVendors ?? [] };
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
/** The vendor's company, only while they're an approved vendor (deactivated members lose access at once). */
const myOrg = (p: Profile) => (p.role === "vendor" && p.status === "approved" ? p.org_id ?? null : null);
const sameOrg = (p: Profile, orgId: string | null | undefined) => !!orgId && myOrg(p) === orgId;
const orgOfUser = (id: string) => db.profiles.find((x) => x.id === id)?.org_id ?? null;
function orgFor(p: Profile): Org {
  const o: Org = { id: uuid(), name: p.company_name || p.full_name || p.email.split("@")[0]!, city: null, profile: {}, role_permissions: {}, created_at: now(), updated_at: now() };
  db.orgs.push(o);
  return o;
}
const admins = () => db.profiles.filter((p) => p.role === "admin" && p.status === "approved");

function canSeeProject(p: Profile, pr: Project) {
  if (isAdmin(p) || pr.client_id === p.id) return true;
  // Requests addressed to a company are only theirs; older ones (no company) are open to every vendor.
  return p.role === "vendor" && p.status === "approved" && pr.status !== "draft" && (!pr.org_id || pr.org_id === myOrg(p));
}
function canSeeProposal(p: Profile, x: Proposal) {
  if (isAdmin(p) || sameOrg(p, x.org_id)) return true;
  const pr = db.projects.find((y) => y.id === x.project_id);
  return !!pr && pr.client_id === p.id && x.status !== "draft";
}
const invited = (brId: string, supplierId: string) => db.invites.some((i) => i.bid_request_id === brId && i.supplier_id === supplierId);
function canSeeBidRequest(p: Profile, br: BidRequest) {
  return isAdmin(p) || sameOrg(p, br.org_id) || invited(br.id, p.id);
}
function canSeeResponse(p: Profile, v: ProjectVendor) {
  const pr = db.projects.find((x) => x.id === v.project_id);
  return isAdmin(p) || sameOrg(p, v.org_id) || (!!pr && pr.client_id === p.id);
}
function canSeeMessage(p: Profile, pr: Project, m: ProjectMessage) {
  if (isAdmin(p) || pr.client_id === p.id) return true;
  return canSeeProject(p, pr) && (m.org_id === null || sameOrg(p, m.org_id));
}
function orgRef(id: string | null | undefined): OrgRef | null {
  const o = id ? db.orgs.find((x) => x.id === id) : undefined;
  return o ? { id: o.id, name: o.name, city: o.city, profile: o.profile } : null;
}
/** Who at a company hears about a project: its estimator, else its team admins (like org_contacts). */
function orgContacts(projectId: string, orgId: string): string[] {
  const pv = db.projectVendors.find((v) => v.project_id === projectId && v.org_id === orgId && v.status === "accepted");
  const est = pv?.estimator_id ? db.profiles.find((x) => x.id === pv.estimator_id && x.status === "approved" && x.org_id === orgId) : undefined;
  if (est) return [est.email];
  return db.profiles.filter((x) => x.org_id === orgId && x.org_role === "admin" && x.status === "approved").map((x) => x.email);
}
function cleanScope(list: string[]) {
  const out: string[] = [];
  for (const raw of list) {
    const v = raw.trim();
    if (!v) continue;
    if (v.length > 60) fail("Keep each item under 60 characters", "22023");
    if (!out.includes(v)) out.push(v);
  }
  if (out.length > 20) fail("Pick at most 20 items", "22023");
  return out;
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
  // An invited email may sign up from the email's link even without picking a role.
  if (!exists && !signUp && openInvitesFor(addr).length) signUp = { role: "vendor" };
  if (!exists && !signUp) throw new ApiError("There's no account with this email yet. Sign up first.", "otp_disabled");
  pendingSignUp = !exists && signUp ? { email: addr, ...signUp } : null;
}
export async function signUpWithPassword(addr: string, password: string, signUp: { role: Exclude<Role, "admin">; fullName?: string }): Promise<{ confirm: boolean }> {
  await tick();
  const problem = passwordProblem(password);
  if (problem) throw new ApiError(problem, "weak_password");
  if (db.profiles.some((p) => p.email.toLowerCase() === addr.toLowerCase())) throw new ApiError("This email already has an account. Sign in instead.", "user_already_exists");
  // Mock mode behaves like a project without email confirmation: signed in at once, pending approval.
  const p: Profile = { ...person(uuid(), signUp.role, addr, signUp.fullName ?? "", null), status: "pending", permissions: [], onboarded: false, created_at: now() };
  db.profiles.push(p);
  afterSignUp(p);
  db.passwords[p.id] = password;
  save();
  setMe(p.id);
  return { confirm: false };
}
export async function verifyEmailCode(addr: string, code: string) {
  await tick();
  if (code !== MOCK_CODE) throw new ApiError(`That code is wrong or has expired. (Mock mode: the code is ${MOCK_CODE}.)`, "otp_expired");
  let p = db.profiles.find((x) => x.email.toLowerCase() === addr.toLowerCase());
  if (!p && pendingSignUp?.email === addr) {
    p = { ...person(uuid(), pendingSignUp.role, addr, pendingSignUp.fullName ?? "", null), status: "pending", permissions: [], onboarded: false, created_at: now() };
    db.profiles.push(p);
    afterSignUp(p);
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
  if (!p || db.passwords[p.id] !== password) throw new ApiError("Wrong email or password. No password yet? Use “Email link”, then set one from your account menu.", "invalid_credentials");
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
  if (!p) return null;
  const o = p.org_id ? db.orgs.find((x) => x.id === p.org_id) : null;
  return clone({ ...p, org: o ? { id: o.id, name: o.name, city: o.city } : null });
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
  if (u.role === "vendor" && !u.org_id) Object.assign(u, { org_id: orgFor(u).id, org_role: "admin" });
  const defaults = u.role === "admin" ? [] : u.role === "vendor" ? rolePerms(db.orgs.find((o) => o.id === u.org_id), u.org_role ?? "admin") : ROLE_PERMISSIONS[u.role];
  Object.assign(u, { status: "approved", permissions: permissions ?? defaults, updated_at: now() });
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
  if (role === "vendor" && !u.org_id && u.status === "approved") Object.assign(u, { org_id: orgFor(u).id, org_role: "admin" });
  if (role !== "vendor") Object.assign(u, { org_id: null, org_role: null });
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
        .map(({ id, vendor_id, org_id, status: s, version_number, amount, currency, sent_at, decided_at }) =>
          ({ id, vendor_id, org_id, status: s, version_number, amount, currency, sent_at, decided_at })),
      project_documents: db.documents.filter((d) => d.project_id === pr.id).map((d) => ({ id: d.id })),
      project_vendors: db.projectVendors.filter((v) => v.project_id === pr.id && canSeeResponse(p, v))
        .map(({ org_id, status: s, expected_by }) => ({ org_id, status: s, expected_by })),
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
      .map((x) => ({ ...x, vendor: ref(x.vendor_id), org: orgRef(x.org_id) })),
    project_vendors: db.projectVendors.filter((v) => v.project_id === id && canSeeResponse(p, v))
      .map((v) => ({ ...v, org: orgRef(v.org_id), estimator: v.estimator_id ? ref(v.estimator_id) : null })),
    project_messages: db.messages.filter((m) => m.project_id === id && canSeeMessage(p, pr, m))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((m) => ({ ...m, author: ref(m.author_id) })),
  });
}
export async function createProject(input: {
  title: string; type: ProjectType; description?: string; address?: string; data?: Record<string, unknown>;
  due_date?: string | null; scope?: string[]; restricted?: Restricted; org_id?: string | null;
}): Promise<Project> {
  await tick();
  const p = me();
  if (p.role !== "client" && !isAdmin(p)) fail("Only clients can create projects", "42501");
  checkProjectOrg(p, p.id, input.org_id);
  const pr: Project = {
    id: uuid(), client_id: p.id, status: "draft", description: null, address: null, data: {}, due_date: null, scope: [], restricted: "no",
    submitted_at: null, created_at: now(), updated_at: now(), ...input,
  };
  db.projects.push(pr);
  return done(pr);
}
export async function updateDraftProject(id: string, patch: Partial<Pick<Project, "title" | "type" | "description" | "address" | "data" | "due_date" | "scope" | "restricted" | "org_id">>): Promise<Project> {
  await tick();
  const pr = ownDraftProject(id);
  if ("org_id" in patch && patch.org_id !== pr.org_id) checkProjectOrg(me(), pr.client_id, patch.org_id);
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
  // Like the database: customers add files to their own project at any stage (deleting is drafts only).
  const pr = db.projects.find((x) => x.id === projectId);
  if (!pr || pr.client_id !== me().id) throw NOT_FOUND("project");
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
  db.profiles.filter((v) => v.role === "vendor" && v.status === "approved" && (!pr.org_id || (v.org_id === pr.org_id && v.org_role === "admin")))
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
  new Set([
    ...db.proposals.filter((x) => x.project_id === id && x.sent_at).map((x) => emailOf(x.vendor_id)),
    ...db.projectVendors.filter((v) => v.project_id === id && v.status === "accepted").flatMap((v) => orgContacts(id, v.org_id)),
  ]).forEach((to) => email(to, "project_closed", { title: pr.title, project_id: pr.id }));
  return done(pr);
}
// ---------- customer portal (Phase 10) ----------
export async function updateRequest(id: string, fields: {
  title: string; due_date: string | null; address: string | null; description: string | null; scope: string[]; restricted: Restricted;
}): Promise<Project> {
  await tick();
  const p = me();
  const pr = db.projects.find((x) => x.id === id);
  if (!pr || pr.client_id !== p.id) throw NOT_FOUND("project");
  if (pr.status !== "submitted" && pr.status !== "quoted") fail(`Only sent requests can be changed here (this one is ${pr.status})`, "22023");
  const title = fields.title.trim();
  if (!title || title.length > 200) fail("Give the project a name (200 characters max)", "22023");
  const next = {
    title, due_date: fields.due_date || null, address: fields.address?.trim() || null, description: fields.description?.trim() || null,
    scope: cleanScope(fields.scope), restricted: fields.restricted,
  };
  const changes: string[] = [];
  if (next.title !== pr.title) changes.push(`name to “${next.title}”`);
  if (next.due_date !== (pr.due_date ?? null)) changes.push(`quotation date to ${next.due_date ?? "none"}`);
  if (next.address !== pr.address) changes.push(`job site to ${next.address ?? "none"}`);
  if (next.scope.join("\n") !== (pr.scope ?? []).join("\n")) changes.push(`what to price to ${next.scope.join(", ") || "nothing listed"}`);
  if (next.restricted !== (pr.restricted ?? "no")) changes.push(`restricted project to ${next.restricted}`);
  if (next.description !== pr.description) changes.push("the notes");
  Object.assign(pr, next, { updated_at: now() });
  if (changes.length) {
    const body = `Changed ${changes.join("; ")}.`;
    db.messages.push({ id: uuid(), project_id: id, org_id: null, author_id: p.id, from_client: true, kind: "change", body, created_at: now() });
    new Set(db.projectVendors.filter((v) => v.project_id === id && v.status === "accepted").flatMap((v) => orgContacts(id, v.org_id)))
      .forEach((to) => email(to, "request_updated", { project_id: id, title: pr.title, changes: body }));
  }
  return done(pr);
}
export async function respondToRequest(projectId: string, response:
  | { accept: true; estimatorId?: string; expectedBy?: string | null }
  | { accept: false; reason: string }): Promise<ProjectVendor> {
  await tick();
  const p = me();
  const org = myOrg(p);
  if (!org || !hasPerm(p, "project.assign")) fail("Your account is not allowed to take on requests", "42501");
  const pr = db.projects.find((x) => x.id === projectId);
  if (!pr || pr.status === "draft") throw NOT_FOUND("project");
  if (pr.status !== "submitted" && pr.status !== "quoted") fail(`Project is ${pr.status} and no longer takes quotations`, "22023");
  let row: ProjectVendor;
  if (response.accept) {
    const est = response.estimatorId ?? p.id;
    if (!db.profiles.some((x) => x.id === est && x.org_id === org && x.role === "vendor" && x.status === "approved"))
      fail("The estimator must be an active member of your team", "22023");
    if (response.expectedBy && response.expectedBy < now().slice(0, 10)) fail("The expected date is in the past", "22023");
    row = { project_id: pr.id, org_id: org!, status: "accepted", estimator_id: est, expected_by: response.expectedBy || null, reason: null, decided_by: p.id, decided_at: now() };
  } else {
    const reason = response.reason.trim();
    if (!reason) fail("Say why you are declining", "22023");
    if (reason.length > 1000) fail("The reason is too long (1000 characters max)", "22023");
    if (db.proposals.some((x) => x.project_id === pr.id && x.org_id === org && ["sent", "revision_requested", "accepted"].includes(x.status)))
      fail("Your company already sent a quotation; withdraw it first", "22023");
    row = { project_id: pr.id, org_id: org!, status: "declined", estimator_id: null, expected_by: null, reason, decided_by: p.id, decided_at: now() };
  }
  db.projectVendors = [...db.projectVendors.filter((v) => !(v.project_id === pr.id && v.org_id === org)), row];
  const o = db.orgs.find((x) => x.id === org);
  email(emailOf(pr.client_id), response.accept ? "request_accepted" : "request_declined", {
    project_id: pr.id, title: pr.title, vendor: o?.name, estimator: row.estimator_id ? ref(row.estimator_id)?.full_name : null,
    expected_by: row.expected_by, reason: row.reason,
  });
  if (row.estimator_id && row.estimator_id !== p.id) email(emailOf(row.estimator_id), "estimator_assigned", { project_id: pr.id, title: pr.title, expected_by: row.expected_by });
  return done(row);
}
export async function postProjectMessage(projectId: string, body: string, orgId?: string | null): Promise<ProjectMessage> {
  await tick();
  const p = me();
  const text = body.trim();
  if (!text) fail("Write a message first", "22023");
  if (text.length > 4000) fail("The message is too long (4000 characters max)", "22023");
  const pr = db.projects.find((x) => x.id === projectId);
  if (!pr) throw NOT_FOUND("project");
  const from = p.full_name || p.email;
  let m: ProjectMessage;
  if (pr.client_id === p.id) {
    if (pr.status === "draft") fail("Send the request before writing to vendors", "22023");
    if (pr.status === "closed") fail("This request is closed", "22023");
    if (orgId && !db.projectVendors.some((v) => v.project_id === pr.id && v.org_id === orgId)
        && !db.proposals.some((x) => x.project_id === pr.id && x.org_id === orgId && x.status !== "draft"))
      fail("That company is not working on this project", "22023");
    m = { id: uuid(), project_id: pr.id, org_id: orgId ?? null, author_id: p.id, from_client: true, kind: "message", body: text, created_at: now() };
    new Set(db.projectVendors.filter((v) => v.project_id === pr.id && v.status === "accepted" && (!orgId || v.org_id === orgId))
      .flatMap((v) => orgContacts(pr.id, v.org_id)))
      .forEach((to) => email(to, "project_message", { project_id: pr.id, title: pr.title, from, body: text.slice(0, 500), to_vendor: true }));
  } else {
    const org = myOrg(p);
    if (!org || !canSeeProject(p, pr) || (orgId && orgId !== org)) throw NOT_FOUND("project");
    if (pr.status === "closed") fail("This request is closed", "22023");
    m = { id: uuid(), project_id: pr.id, org_id: org, author_id: p.id, from_client: false, kind: "message", body: text, created_at: now() };
    email(emailOf(pr.client_id), "project_message", {
      project_id: pr.id, title: pr.title, from: `${from}, ${db.orgs.find((x) => x.id === org)?.name ?? ""}`, body: text.slice(0, 500), to_vendor: false,
    });
  }
  db.messages.push(m);
  return done(m);
}
/** Mock mode "reads" a plan at once with sample items for the project's type (the real reader is Claude in extract-plan). */
const SAMPLE_READING: Record<ProjectType, ExtractedItem[]> = {
  window: [
    { tag: "A", category: "window", description: "Fixed window, aluminum, 1\" insulated low-E", width_in: 48, height_in: 72, quantity: 24, material: null, location: "North and south elevations", confidence: 0.93 },
    { tag: "B", category: "window", description: "Casement window, outswing", width_in: 48, height_in: 45, quantity: 12, material: null, location: "East and west elevations", confidence: 0.88 },
    { tag: "C", category: "window", description: "Clerestory window (type not detailed)", width_in: null, height_in: null, quantity: null, material: null, location: "North elevation", confidence: 0.4 },
  ],
  door: [
    { tag: "SF-1", category: "storefront", description: "Storefront entry, pair 6'-0\" × 7'-0\" with transom", width_in: 72, height_in: 102, quantity: 1, material: null, location: "Vestibule", confidence: 0.9 },
    { tag: "101–138", category: "door", description: "Solid-core wood door, hollow metal frame 16 ga", width_in: 36, height_in: 84, quantity: 38, material: null, location: "Interior", confidence: 0.86 },
    { tag: "104", category: "hardware", description: "Door 104 hardware, set 7 (not in the schedule)", width_in: null, height_in: null, quantity: 1, material: null, location: null, confidence: 0.5 },
  ],
  glass: [
    { tag: "GR-1", category: "railing", description: "Frameless glass railing, ½\" tempered", width_in: null, height_in: 42, quantity: 30, material: null, location: "Back deck", confidence: 0.9 },
    { tag: null, category: "hardware", description: "Stainless standoffs", width_in: null, height_in: null, quantity: 24, material: null, location: null, confidence: 0.8 },
  ],
  stairs: [
    { tag: "ST-1", category: "stairs", description: "Steel pan stair, 14 risers", width_in: 48, height_in: null, quantity: 2, material: null, location: "Stair 1 and 2", confidence: 0.85 },
    { tag: null, category: "railing", description: "Guard and handrail", width_in: null, height_in: 42, quantity: null, material: null, location: null, confidence: 0.5 },
  ],
};
export async function extractPlan(documentId: string): Promise<{ status: string; document_id?: string }> {
  await tick();
  const d = db.documents.find((x) => x.id === documentId);
  if (!d) throw NOT_FOUND("document");
  const pr = project(d.project_id);
  const items = clone(SAMPLE_READING[pr.type]);
  Object.assign(d, { extraction_status: "done", extraction_error: null, extraction_started_at: null,
    extracted_data: { project_type: pr.type, items, notes: ["Mock reading: sample items, not read from your file."] } });
  email(me().email, "extraction_done", { project_id: pr.id, document_id: d.id, name: d.name, title: pr.title, items: items.length, for_vendor: me().role === "vendor" });
  save();
  return { status: "processing", document_id: d.id };
}

// ---------- takeoff & estimate ----------
/** Me and my company, when I may change the takeoff. */
function takeoffEditor() {
  const p = me();
  const o = myOrg(p);
  if (!o || !hasPerm(p, "estimate.manage")) fail("You're not allowed to change the takeoff", "42501");
  return { p, o: o! };
}
const lineOk = (l: TakeoffLineInput | Partial<TakeoffLineInput>) => {
  if (l.description !== undefined && !l.description.trim()) fail("Some of the values aren't valid. Check the form and try again.", "23514");
  if (l.description !== undefined && l.description.trim().length > 300) fail("Keep the description under 300 characters.", "23514");
  if (l.quantity !== undefined && (!(Number(l.quantity) >= 0) || Number(l.quantity) > 1_000_000)) fail("Some of the values aren't valid. Check the form and try again.", "23514");
  if (l.category !== undefined && !TAKEOFF_CATEGORIES.includes(l.category)) fail("Some of the values aren't valid. Check the form and try again.", "23514");
};
export async function listTakeoff(projectId: string): Promise<TakeoffLine[]> {
  await tick();
  const p = me();
  return clone(db.takeoff.filter((l) => l.project_id === projectId && (isAdmin(p) || sameOrg(p, l.org_id)))
    .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at)));
}
export async function addTakeoffLine(projectId: string, line: TakeoffLineInput): Promise<TakeoffLine> {
  await tick();
  const p = me();
  const o = myOrg(p);
  if (!o) fail("Only vendor teams keep a takeoff", "42501");
  if (!hasPerm(p, "estimate.manage")) fail("You're not allowed to do that. If your account is new, an admin may still need to approve it.", "42501");
  project(projectId);
  lineOk(line);
  const l: TakeoffLine = {
    id: uuid(), project_id: projectId, org_id: o!, position: line.position ?? 0, tag: line.tag ?? null, category: line.category ?? "other",
    description: line.description.trim(), quantity: Number(line.quantity ?? 1), unit: (line.unit ?? "ea").trim() || "ea",
    width_in: line.width_in ?? null, height_in: line.height_in ?? null, location: line.location ?? null, note: line.note ?? null,
    source: "manual", document_id: null, status: line.status ?? "ok", included: line.included ?? true,
    created_by: p.id, created_at: now(), updated_at: now(),
  };
  db.takeoff.push(l);
  return done(l);
}
export async function updateTakeoffLine(id: string, patch: Partial<TakeoffLineInput>): Promise<TakeoffLine> {
  await tick();
  const p = me();
  const l = db.takeoff.find((x) => x.id === id && sameOrg(p, x.org_id));
  if (!l || !hasPerm(p, "estimate.manage")) fail("You're not allowed to change the takeoff.", "42501");
  lineOk(patch);
  Object.assign(l!, patch, patch.description !== undefined ? { description: patch.description.trim() } : {}, { updated_at: now() });
  return done(l!);
}
export async function deleteTakeoffLine(id: string) {
  await tick();
  const p = me();
  if (!hasPerm(p, "estimate.manage")) return;
  const gone = db.takeoff.filter((l) => l.id === id && sameOrg(p, l.org_id)).map((l) => l.id);
  db.takeoff = db.takeoff.filter((l) => !gone.includes(l.id));
  db.components = db.components.filter((c) => !gone.includes(c.line_id));
  save();
}
export async function importTakeoff(documentId: string, replace = false): Promise<number> {
  await tick();
  const { p, o } = takeoffEditor();
  const d = db.documents.find((x) => x.id === documentId);
  if (!d) throw NOT_FOUND("document");
  project(d.project_id);
  const items = d.extracted_data?.items;
  if (d.extraction_status !== "done" || !Array.isArray(items)) fail("This plan hasn't been read yet", "22023");
  if (db.takeoff.some((l) => l.org_id === o && l.document_id === d.id)) {
    if (!replace) fail("Items from this plan are already on your takeoff", "22023");
    const gone = db.takeoff.filter((l) => l.org_id === o && l.document_id === d.id).map((l) => l.id);
    db.takeoff = db.takeoff.filter((l) => !gone.includes(l.id));
    db.components = db.components.filter((c) => !gone.includes(c.line_id));
  }
  let pos = Math.max(0, ...db.takeoff.filter((l) => l.org_id === o && l.project_id === d.project_id).map((l) => l.position));
  let n = 0;
  for (const it of items!.slice(0, 500)) {
    if (!it || typeof it !== "object") continue;
    let cat = (it.category ?? "other").trim().toLowerCase();
    if (!TAKEOFF_CATEGORIES.includes(cat as TakeoffCategory)) cat = cat.replace(/s$/, "");
    if (!TAKEOFF_CATEGORIES.includes(cat as TakeoffCategory)) cat = "other";
    const q = typeof it.quantity === "number" && it.quantity >= 0 && it.quantity <= 1_000_000 ? Math.round(it.quantity * 100) / 100 : null;
    const size = (v: number | null) => (typeof v === "number" && v > 0 && v < 100_000 ? v : null);
    const unsure = typeof it.confidence === "number" && it.confidence < 0.7;
    const unit = (it as { unit?: string }).unit;
    db.takeoff.push({
      id: uuid(), project_id: d.project_id, org_id: o!, position: ++pos, tag: it.tag?.trim() || null, category: cat as TakeoffCategory,
      description: (it.description?.trim() || it.material?.trim() || it.tag?.trim() || `Item from ${d.name}`).slice(0, 300),
      quantity: q ?? 1, unit: unit?.trim() || "ea", width_in: size(it.width_in), height_in: size(it.height_in), location: it.location?.trim() || null,
      note: q == null ? "The plan reader couldn't read the quantity. Check it on the plan." : unsure ? "The plan reader wasn't sure about this item. Check it on the plan." : null,
      source: "ai", document_id: d.id, status: q == null || unsure ? "review" : "ai", included: true,
      created_by: p.id, created_at: now(), updated_at: now(),
    });
    n++;
  }
  save();
  return n;
}
export async function getEstimate(projectId: string): Promise<{ estimate: Estimate | null; components: EstimateComponent[] }> {
  await tick();
  const p = me();
  const sees = (orgId: string) => isAdmin(p) || (sameOrg(p, orgId) && (hasPerm(p, "prices.view") || hasPerm(p, "estimate.manage")));
  const lines = new Set(db.takeoff.filter((l) => l.project_id === projectId).map((l) => l.id));
  return clone({
    estimate: db.estimates.find((e) => e.project_id === projectId && sees(e.org_id)) ?? null,
    components: db.components.filter((c) => lines.has(c.line_id) && sees(c.org_id)).sort((a, b) => a.position - b.position),
  });
}
export async function saveEstimate(projectId: string, settings: EstimateSettings, components: EstimateComponentInput[]): Promise<Estimate> {
  await tick();
  const p = me();
  const o = myOrg(p);
  if (!o || !hasPerm(p, "estimate.manage")) fail("You're not allowed to change estimates", "42501");
  project(projectId);
  const bad = "Some of the values aren't valid. Check the form and try again.";
  if (!(settings.margin_pct >= 0 && settings.margin_pct < 90) || !(settings.overhead_pct >= 0 && settings.overhead_pct <= 100) || !(settings.labor_rate >= 0)) fail(bad, "23514");
  const mine = new Set(db.takeoff.filter((l) => l.project_id === projectId && l.org_id === o).map((l) => l.id));
  const next: EstimateComponent[] = components.map((c, i) => {
    if (!mine.has(c.line_id)) fail(`Component ${i + 1} belongs to an item that isn't on this takeoff`, "22023");
    if (!COST_KINDS.includes(c.kind) || !c.name.trim() || !(c.per_unit >= 0) || !(c.waste_pct >= 0 && c.waste_pct <= 100) || !(c.unit_cost >= 0)) fail(bad, "23514");
    return { ...c, id: uuid(), org_id: o!, position: i + 1, name: c.name.trim(), unit: c.unit.trim() || "ea" };
  });
  db.components = db.components.filter((c) => !mine.has(c.line_id)).concat(next);
  let e = db.estimates.find((x) => x.project_id === projectId && x.org_id === o);
  if (!e) { e = { project_id: projectId, org_id: o!, ...settings, updated_by: p.id, updated_at: now() }; db.estimates.push(e); }
  else Object.assign(e, settings, { updated_by: p.id, updated_at: now() });
  return done(e);
}

// ---------- rate cards ----------
export async function listRateCards(): Promise<RateCard[]> {
  await tick();
  const p = me();
  return clone(db.rateCards.filter((c) => isAdmin(p) || sameOrg(p, c.org_id)).sort((a, b) => a.name.localeCompare(b.name)));
}
export async function saveRateCard(card: Partial<RateCard> & { name: string; items: RateCardItem[] }): Promise<RateCard> {
  await tick();
  const p = need("ratecard.manage");
  const { id, vendor_id: _v, created_at: _c, updated_at: _u, ...fields } = card;
  if (id) {
    const c = db.rateCards.find((x) => x.id === id && sameOrg(p, x.org_id));
    if (!c) throw NOT_FOUND("rate card");
    Object.assign(c, fields, { updated_at: now() });
    return done(c);
  }
  const c: RateCard = { id: uuid(), vendor_id: p.id, org_id: myOrg(p), project_type: null, currency: "USD", is_active: true, created_at: now(), updated_at: now(), ...fields };
  db.rateCards.push(c);
  return done(c);
}
export async function deleteRateCard(id: string) {
  await tick();
  const p = me();
  if (!hasPerm(p, "ratecard.manage")) return;
  db.rateCards = db.rateCards.filter((c) => !(c.id === id && sameOrg(p, c.org_id)));
  save();
}

// ---------- proposals ----------
function withRefs(x: Proposal): ProposalWithRefs {
  const pr = db.projects.find((y) => y.id === x.project_id);
  return { ...x, vendor: ref(x.vendor_id), project: pr ? { id: pr.id, title: pr.title, type: pr.type, status: pr.status, client_id: pr.client_id } : null, org: orgRef(x.org_id) };
}
function ownProposal(id: string) {
  const x = db.proposals.find((y) => y.id === id);
  if (!x || !sameOrg(me(), x.org_id)) throw NOT_FOUND("proposal");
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
  const mine = db.proposals.filter((x) => x.project_id === pr.id && x.org_id === myOrg(p));
  const x: Proposal = {
    ...input, id: uuid(), vendor_id: p.id, org_id: myOrg(p), version_number: mine.reduce((m, y) => Math.max(m, y.version_number), 0) + 1,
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
  db.proposals.filter((y) => y.project_id === pr.id && y.org_id === x.org_id && (y.status === "sent" || y.status === "revision_requested"))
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
export async function decideProposal(id: string, decision: "accepted" | "rejected" | "revision_requested", note?: string, reference?: string): Promise<Proposal> {
  await tick();
  const x = db.proposals.find((y) => y.id === id);
  const pr = x && db.projects.find((y) => y.id === x.project_id);
  if (!x || !pr || pr.client_id !== me().id) throw NOT_FOUND("proposal");
  if (x.status !== "sent") fail(`This proposal is ${x.status} and cannot be decided`, "22023");
  if (pr.status !== "submitted" && pr.status !== "quoted") fail(`Project is already ${pr.status}`, "22023");
  const refText = reference?.trim() || null;
  if (refText && refText.length > 100) fail("The reference is too long (100 characters max)", "22023");
  Object.assign(x, { status: decision, decided_at: now(), decision_note: note?.trim() || null, client_reference: decision === "accepted" ? refText : null });
  const payload = { title: pr.title, version: x.version_number, project_id: pr.id, note: x.decision_note, reference: x.client_reference };
  if (decision === "accepted") {
    pr.status = "accepted";
    db.proposals.filter((y) => y.project_id === pr.id && y.id !== x.id && (y.status === "sent" || y.status === "revision_requested")).forEach((y) => {
      Object.assign(y, { status: "rejected", decided_at: now() });
      email(emailOf(y.vendor_id), "proposal_rejected", { ...payload, version: y.version_number, note: null });
    });
  }
  const tpl = decision === "accepted" ? "proposal_accepted" : decision === "rejected" ? "proposal_rejected" : "revision_requested";
  new Set([emailOf(x.vendor_id), ...(x.org_id ? orgContacts(pr.id, x.org_id) : [])]).forEach((to) => email(to, tpl, payload));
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
  const own = isAdmin(p) || sameOrg(p, br.org_id);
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
  const br: BidRequest = { id: uuid(), project_id: input.project_id, vendor_id: p.id, org_id: myOrg(p), title: input.title, items: input.items,
    due_date: input.due_date || null, status: "open", created_at: now(), updated_at: now() };
  db.bidRequests.push(br);
  invite(br, input.supplier_ids);
  return done(br);
}
function ownBidRequest(id: string) {
  const br = db.bidRequests.find((x) => x.id === id);
  if (!br || !sameOrg(me(), br.org_id)) throw NOT_FOUND("bid request");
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
  if (!b || !br || !sameOrg(me(), br.org_id)) throw NOT_FOUND("bid");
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

// ---------- vendor team & company (Phase 9) ----------
const isOpen = (i: OrgInvite) => !i.accepted_at && !i.revoked_at && i.expires_at > now();
function openInvitesFor(addr: string) {
  return db.orgInvites.filter((i) => i.email.toLowerCase() === addr.toLowerCase() && isOpen(i))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
/** Joins the invited company with the invited role. Like the database: pending accounts stay pending (an admin approves
 *  every new account); approved accounts get the role's permissions at once. */
function joinTeam(p: Profile, inv: OrgInvite) {
  const o = db.orgs.find((x) => x.id === inv.org_id)!;
  const approved = p.status === "approved";
  Object.assign(p, { role: "vendor", org_id: o.id, org_role: inv.org_role,
    permissions: approved ? rolePerms(o, inv.org_role) : [], company_name: o.name, updated_at: now() });
  Object.assign(inv, { accepted_at: now(), accepted_by: p.id });
  email(emailOf(inv.invited_by ?? ""), "team_invite_accepted", { email: p.email, role: inv.org_role, pending: !approved });
}
function teamAdmin(orgId?: string | null): { p: Profile; o: Org } {
  const p = me();
  if (orgId && isAdmin(p)) {
    const o = db.orgs.find((x) => x.id === orgId);
    if (!o) throw NOT_FOUND("company");
    return { p, o };
  }
  if (orgId && orgId !== myOrg(p)) fail("Only your team admin can do that", "42501");
  const id = myOrg(p);
  if (!id || !hasPerm(p, "team.manage")) fail("Only your team admin can do that", "42501");
  return { p, o: db.orgs.find((x) => x.id === id)! };
}
function member(o: Org, userId: string) {
  const u = db.profiles.find((x) => x.id === userId && x.org_id === o.id);
  if (!u) throw NOT_FOUND("team member");
  return u;
}
const isLastAdmin = (o: Org, userId: string) => {
  const admins = db.profiles.filter((x) => x.org_id === o.id && x.org_role === "admin" && x.status === "approved");
  return admins.length === 1 && admins[0]!.id === userId;
};
function inviteEmail(o: Org, inv: OrgInvite, by: Profile) {
  email(inv.email, "team_invite", { org: o.name, role: inv.org_role, by: by.full_name || by.email, email: inv.email, expires_at: inv.expires_at });
}

export async function getMyOrg(): Promise<Org | null> {
  await tick();
  const id = orgOfUser(me().id);
  const o = id ? db.orgs.find((x) => x.id === id) : null;
  return o ? clone(o) : null;
}
export async function getOrg(id: string): Promise<Org> {
  await tick();
  me();
  const o = db.orgs.find((x) => x.id === id);
  if (!o) throw NOT_FOUND("company");
  return clone(o);
}
export async function updateMyOrg(patch: { name?: string; city?: string | null; profile?: OrgProfile }): Promise<Org> {
  await tick();
  const { o } = teamAdmin();
  if (patch.name !== undefined && !patch.name.trim()) fail("Give the company a name", "23514");
  Object.assign(o, patch, { updated_at: now() });
  if (patch.name) db.profiles.filter((x) => x.org_id === o.id).forEach((x) => { x.company_name = patch.name!; });
  return done(o);
}
export async function listTeam(): Promise<TeamMember[]> {
  await tick();
  const id = myOrg(me());
  if (!id) return [];
  const order = { approved: 0, pending: 1, suspended: 2 } as const;
  return clone(db.profiles.filter((x) => x.org_id === id && x.org_role)
    .sort((a, b) => order[a.status] - order[b.status] || (a.full_name || a.email).localeCompare(b.full_name || b.email))
    .map((x) => ({ id: x.id, email: x.email, full_name: x.full_name, org_role: x.org_role!, status: x.status,
      permissions: x.permissions, last_sign_in_at: x.id === meId ? now() : x.updated_at, created_at: x.created_at })));
}
export async function listOrgInvites(orgId?: string): Promise<OrgInvite[]> {
  await tick();
  const p = me();
  if (isAdmin(p)) return clone(db.orgInvites.filter((i) => (!orgId || i.org_id === orgId) && !i.accepted_at && !i.revoked_at)
    .sort((a, b) => b.created_at.localeCompare(a.created_at)));
  const id = myOrg(p);
  if (!id || !hasPerm(p, "team.manage")) return [];
  return clone(db.orgInvites.filter((i) => i.org_id === id && !i.accepted_at && !i.revoked_at)
    .sort((a, b) => b.created_at.localeCompare(a.created_at)));
}
export async function inviteTeamMembers(emails: string[], role: OrgRole, orgId?: string): Promise<OrgInvite[]> {
  await tick();
  const { p, o } = teamAdmin(orgId);
  if (!ORG_ROLES.includes(role)) fail(`Unknown role ${role}`, "22023");
  const list = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!list.length) fail("Add at least one email", "22023");
  for (const e of list) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) fail(`"${e}" is not an email address`, "22023");
    if (db.profiles.some((x) => x.email.toLowerCase() === e && x.org_id === o.id)) fail(`${e} is already on the team`, "22023");
  }
  const out = list.map((e) => {
    db.orgInvites.filter((i) => i.org_id === o.id && i.email === e && isOpen(i)).forEach((i) => { i.revoked_at = now(); });
    const inv: OrgInvite = { id: uuid(), org_id: o.id, email: e, org_role: role, invited_by: p.id, created_at: now(),
      expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), accepted_at: null, accepted_by: null, revoked_at: null };
    db.orgInvites.push(inv);
    inviteEmail(o, inv, p);
    return inv;
  });
  return done(out);
}
function openInvite(o: Org, id: string) {
  const inv = db.orgInvites.find((i) => i.id === id && i.org_id === o.id && !i.accepted_at && !i.revoked_at);
  if (!inv) throw NOT_FOUND("invite");
  return inv;
}
const inviteOrg = (id: string) => (isAdmin(me()) ? db.orgInvites.find((i) => i.id === id)?.org_id : undefined);
export async function resendOrgInvite(id: string): Promise<OrgInvite> {
  await tick();
  const { p, o } = teamAdmin(inviteOrg(id));
  const inv = openInvite(o, id);
  Object.assign(inv, { expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), invited_by: p.id });
  inviteEmail(o, inv, p);
  return done(inv);
}
export async function revokeOrgInvite(id: string): Promise<OrgInvite> {
  await tick();
  const { o } = teamAdmin(inviteOrg(id));
  const inv = openInvite(o, id);
  inv.revoked_at = now();
  return done(inv);
}
export async function setMemberRole(userId: string, role: OrgRole): Promise<Profile> {
  await tick();
  const { o } = teamAdmin();
  if (!ORG_ROLES.includes(role)) fail(`Unknown role ${role}`, "22023");
  const u = member(o, userId);
  if (role !== "admin" && isLastAdmin(o, userId)) fail("Make someone else admin first: a team needs at least one admin", "22023");
  Object.assign(u, { org_role: role, permissions: rolePerms(o, role), updated_at: now() });
  return done(u);
}
export async function deactivateMember(userId: string): Promise<Profile> {
  await tick();
  const { p, o } = teamAdmin();
  if (userId === p.id) fail("You cannot deactivate yourself", "22023");
  const u = member(o, userId);
  if (u.status !== "approved") fail("Only active members can be deactivated", "22023");
  if (isLastAdmin(o, userId)) fail("A team needs at least one admin", "22023");
  Object.assign(u, { status: "suspended", updated_at: now() });
  return done(u);
}
export async function reactivateMember(userId: string): Promise<Profile> {
  await tick();
  const { o } = teamAdmin();
  const u = member(o, userId);
  if (u.status !== "suspended") fail("Only deactivated members can be reactivated", "22023");
  Object.assign(u, { status: "approved", permissions: rolePerms(o, u.org_role ?? "drafter"), updated_at: now() });
  return done(u);
}
export async function setRolePermissions(matrix: Org["role_permissions"]): Promise<Org> {
  await tick();
  const { o } = teamAdmin();
  const allowed = new Set(rolePerms(null, "pm"));
  for (const [r, perms] of Object.entries(matrix)) {
    if (!["pm", "purchasing", "drafter"].includes(r)) fail(`Unknown or fixed role ${r}`, "22023");
    const bad = (perms ?? []).find((x) => !allowed.has(x));
    if (bad) fail(`Permission ${bad} cannot be given to a team role`, "22023");
  }
  o.role_permissions = clone(matrix);
  db.profiles.filter((x) => x.org_id === o.id && x.org_role && x.org_role !== "admin" && x.status === "approved")
    .forEach((x) => { x.permissions = rolePerms(o, x.org_role!); });
  return done(o);
}
export async function listMyOrgInvites(): Promise<MyOrgInvite[]> {
  await tick();
  const p = me();
  return clone(openInvitesFor(p.email).map((i) => {
    const by = db.profiles.find((x) => x.id === i.invited_by);
    return { id: i.id, org_id: i.org_id, org_name: db.orgs.find((o) => o.id === i.org_id)?.name ?? "", org_role: i.org_role,
      invited_by_name: by ? by.full_name || by.email : null, created_at: i.created_at, expires_at: i.expires_at };
  }));
}
export async function acceptOrgInvite(id: string): Promise<Profile> {
  await tick();
  const p = me();
  const inv = openInvitesFor(p.email).find((i) => i.id === id);
  if (!inv) fail("This invite has expired or was withdrawn; ask for a new one", "P0002");
  if (p.status === "approved" && p.role !== "vendor") fail(`This email already has a ${p.role} account; ask your team admin to invite a different address`, "22023");
  if (p.status === "suspended") fail("This account is suspended", "42501");
  const old = p.org_id ? db.orgs.find((o) => o.id === p.org_id) : null;
  if (old && old.id !== inv!.org_id && isLastAdmin(old, p.id) && db.profiles.some((x) => x.org_id === old.id && x.id !== p.id && x.status === "approved"))
    fail("You are the only admin of your current company; make someone else admin first", "22023");
  joinTeam(p, inv!);
  return done(p);
}

// ---------- admin: companies ----------
export async function listOrgsAdmin(): Promise<AdminOrg[]> {
  await tick();
  admin();
  return clone(db.orgs.map((o) => {
    const people = db.profiles.filter((p) => p.org_id === o.id && p.org_role);
    return {
      id: o.id, name: o.name, city: o.city, created_at: o.created_at,
      members: people.length, active_members: people.filter((p) => p.status === "approved").length,
      admins: people.filter((p) => p.org_role === "admin").map((p) => p.full_name || p.email),
      open_invites: db.orgInvites.filter((i) => i.org_id === o.id && isOpen(i)).length,
    };
  }).sort((a, b) => a.name.localeCompare(b.name)));
}
export async function adminCreateOrg(input: { name: string; city?: string | null; ownerEmail: string }): Promise<Org> {
  await tick();
  const p = admin();
  const name = input.name.trim();
  const e = input.ownerEmail.trim().toLowerCase();
  if (!name || name.length > 200) fail("Give the company a name (200 characters max)", "22023");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) fail("Add the email of the company's first admin", "22023");
  if (db.orgs.some((o) => o.name.trim().toLowerCase() === name.toLowerCase())) fail(`A company called ${name} already exists`, "23505");
  const existing = db.profiles.find((x) => x.email.toLowerCase() === e);
  if (existing?.role === "vendor" && existing.org_id) fail(`${e} already belongs to ${db.orgs.find((o) => o.id === existing.org_id)?.name}`, "22023");
  if (existing && existing.role !== "vendor") fail(`${e} already has a ${existing.role} account`, "22023");
  const o: Org = { id: uuid(), name, city: input.city?.trim() || null, profile: {}, role_permissions: {}, created_at: now(), updated_at: now() };
  db.orgs.push(o);
  const inv: OrgInvite = { id: uuid(), org_id: o.id, email: e, org_role: "admin", invited_by: p.id, created_at: now(),
    expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), accepted_at: null, accepted_by: null, revoked_at: null };
  db.orgInvites.push(inv);
  inviteEmail(o, inv, p);
  return done(o);
}
export async function listOrgMembers(orgId: string): Promise<Profile[]> {
  await tick();
  admin();
  return clone(db.profiles.filter((p) => p.org_id === orgId).sort((a, b) => a.created_at.localeCompare(b.created_at)));
}

// ---------- customers by invitation ----------
/** Like guard_project_org: requests go only to a company that invited the customer. */
function checkProjectOrg(p: Profile, clientId: string, orgId: string | null | undefined) {
  if (!orgId || isAdmin(p)) return;
  if (!db.clientVendors.some((c) => c.client_id === clientId && c.org_id === orgId)) fail("You can send requests only to vendors who invited you", "42501");
}
const inviteOpen = (i: CustomerInvite) => !i.accepted_at && !i.revoked_at && i.expires_at > now();
function linkCustomer(p: Profile, inv: CustomerInvite) {
  if (!db.clientVendors.some((c) => c.client_id === p.id && c.org_id === inv.org_id)) {
    db.clientVendors.push({ client_id: p.id, org_id: inv.org_id, invite_id: inv.id, created_at: now() });
  }
  Object.assign(inv, { accepted_at: now(), accepted_by: p.id });
  email(emailOf(inv.invited_by ?? ""), "customer_joined", { email: inv.email, name: inv.name, pending: p.status !== "approved" });
}
/** New account: a team invite makes them a vendor; otherwise a customer is linked to every company that invited them. */
function afterSignUp(p: Profile) {
  const team = openInvitesFor(p.email)[0];
  if (team) return joinTeam(p, team);
  if (p.role !== "client") return;
  db.customerInvites.filter((i) => i.email === p.email.toLowerCase() && inviteOpen(i)).forEach((i) => linkCustomer(p, i));
}
function customerInviter() {
  const p = me();
  const o = myOrg(p);
  if (!o || !(hasPerm(p, "proposal.create") || hasPerm(p, "project.assign"))) fail("You're not allowed to invite customers", "42501");
  return { p, o: o! };
}
function inviteMail(inv: CustomerInvite) {
  const o = db.orgs.find((x) => x.id === inv.org_id);
  const by = db.profiles.find((x) => x.id === inv.invited_by);
  email(inv.email, "customer_invite", { invite_id: inv.id, org_name: o?.name, from: by?.full_name || o?.name, name: inv.name, message: inv.message,
    existing: db.profiles.some((x) => x.email.toLowerCase() === inv.email) });
}
export async function inviteCustomer(addr: string, name?: string | null, message?: string | null): Promise<CustomerInvite> {
  await tick();
  const { p, o } = customerInviter();
  const e = addr.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) fail("Enter a valid email address", "22023");
  const acct = db.profiles.find((x) => x.email.toLowerCase() === e);
  if (acct && acct.role !== "client") fail(`${e} already has a ${acct.role} account; invite a different address`, "22023");
  if (acct && db.clientVendors.some((c) => c.client_id === acct.id && c.org_id === o)) fail(`${e} is already your customer`, "22023");
  db.customerInvites.filter((i) => i.org_id === o && i.email === e && !i.accepted_at && !i.revoked_at).forEach((i) => { i.revoked_at = now(); });
  const inv: CustomerInvite = { id: uuid(), org_id: o, email: e, name: name?.trim() || null, message: message?.trim() || null, invited_by: p.id,
    created_at: now(), expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), accepted_at: null, accepted_by: null, revoked_at: null };
  db.customerInvites.push(inv);
  inviteMail(inv);
  return done(inv);
}
export async function listCustomerInvites(): Promise<CustomerInvite[]> {
  await tick();
  const p = me();
  return clone(db.customerInvites.filter((i) => (isAdmin(p) || sameOrg(p, i.org_id)) && !i.accepted_at && !i.revoked_at)
    .sort((a, b) => b.created_at.localeCompare(a.created_at)));
}
function myOpenInvite(id: string) {
  const { o } = customerInviter();
  const inv = db.customerInvites.find((i) => i.id === id && i.org_id === o && !i.accepted_at && !i.revoked_at);
  if (!inv) throw NOT_FOUND("invite");
  return inv;
}
export async function resendCustomerInvite(id: string): Promise<CustomerInvite> {
  await tick();
  const inv = myOpenInvite(id);
  inv.expires_at = new Date(Date.now() + 30 * 864e5).toISOString();
  inviteMail(inv);
  return done(inv);
}
export async function revokeCustomerInvite(id: string): Promise<CustomerInvite> {
  await tick();
  const inv = myOpenInvite(id);
  inv.revoked_at = now();
  return done(inv);
}
export async function listCustomers(): Promise<OrgCustomer[]> {
  await tick();
  const o = myOrg(me());
  return clone(db.clientVendors.filter((c) => c.org_id === o).flatMap((c) => {
    const p = db.profiles.find((x) => x.id === c.client_id);
    if (!p) return [];
    const reqs = db.projects.filter((x) => x.client_id === p.id && x.org_id === o && x.status !== "draft");
    return [{ id: p.id, email: p.email, full_name: p.full_name, company_name: p.company_name, status: p.status, joined_at: c.created_at,
      requests: reqs.length, open_requests: reqs.filter((x) => x.status === "submitted" || x.status === "quoted").length }];
  }).sort((a, b) => b.joined_at.localeCompare(a.joined_at)));
}
export async function getCustomerInviteInfo(id: string): Promise<CustomerInviteInfo | null> {
  await tick();
  const i = db.customerInvites.find((x) => x.id === id);
  if (!i) return null;
  const o = db.orgs.find((x) => x.id === i.org_id);
  const by = db.profiles.find((x) => x.id === i.invited_by);
  return clone({ org_name: o?.name ?? "", org_city: o?.city ?? null, from_name: by?.full_name || o?.name || "", email: i.email, name: i.name, message: i.message,
    state: i.accepted_at ? "accepted" : i.revoked_at ? "withdrawn" : i.expires_at <= now() ? "expired" : "open" });
}
export async function acceptCustomerInvite(id: string) {
  await tick();
  const p = me();
  const inv = db.customerInvites.find((i) => i.id === id && i.email === p.email.toLowerCase() && inviteOpen(i));
  if (!inv) fail("This invite has expired or was withdrawn; ask your vendor for a new one", "P0002");
  if (p.role !== "client") fail(`This email has a ${p.role} account; customers need their own account`, "22023");
  linkCustomer(p, inv!);
  return done(db.clientVendors.find((c) => c.client_id === p.id && c.org_id === inv!.org_id)!);
}
export async function listMyCustomerInvites(): Promise<MyCustomerInvite[]> {
  await tick();
  const p = me();
  return clone(db.customerInvites
    .filter((i) => i.email === p.email.toLowerCase() && inviteOpen(i) && !db.clientVendors.some((c) => c.client_id === p.id && c.org_id === i.org_id))
    .map((i) => ({ id: i.id, org_id: i.org_id, org_name: db.orgs.find((o) => o.id === i.org_id)?.name ?? "",
      from_name: db.profiles.find((x) => x.id === i.invited_by)?.full_name || "", message: i.message, created_at: i.created_at })));
}
export async function listMyVendors(): Promise<MyVendor[]> {
  await tick();
  const p = me();
  return clone(db.clientVendors.filter((c) => c.client_id === p.id || isAdmin(p) || sameOrg(p, c.org_id))
    .map((c) => ({ org_id: c.org_id, created_at: c.created_at, org: orgRef(c.org_id) })));
}

/** Mock "AI": a letter built from the company page and the project, so the screens can be tried without a key. */
export async function draftProposalText(proposalId: string): Promise<ProposalDraftText> {
  await tick();
  const x = db.proposals.find((y) => y.id === proposalId);
  if (!x || !sameOrg(me(), x.org_id)) throw NOT_FOUND("quotation");
  if (x.status !== "draft") fail("Only drafts can be rewritten. Start a new version first.", "function");
  const pr = db.projects.find((y) => y.id === x.project_id);
  const o = db.orgs.find((y) => y.id === x.org_id);
  const client = pr ? db.profiles.find((y) => y.id === pr.client_id) : undefined;
  const lines = x.data?.lines ?? [];
  const total = x.amount != null ? `${x.currency} ${x.amount.toLocaleString("en-US")}` : "the total below";
  const prof = o?.profile ?? {};
  return {
    cover_letter: [
      `Dear ${client?.full_name || "customer"},`,
      `Thank you for asking ${o?.name ?? "us"} to price ${pr?.title ?? "your project"}. We went through your plans line by line, and our price for the work described below is ${total}.`,
      `${prof.about ?? "We supply and install every item ourselves, so one team is responsible from order to the last installed unit."} If anything in the plans changes, tell us and we'll update this quotation the same day.`,
      `Kind regards,\n${o?.name ?? ""}`,
    ].join("\n\n"),
    highlights: [
      ...(prof.stats ?? []).slice(0, 2).map((s) => `${s.value} ${s.label}.`),
      ...(prof.differentiators ?? []).slice(0, 2).map((d) => `${d.title}: ${d.text}`),
      ...(prof.projects?.[0] ? [`We've done similar work, such as ${prof.projects[0].name}${prof.projects[0].scope ? ` (${prof.projects[0].scope})` : ""}.`] : []),
    ].slice(0, 5),
    scope: `Supply and installation of ${lines.length ? lines.map((l) => l.description).slice(0, 6).join(", ") : "the items listed"} at ${pr?.address || "the job site"}, as shown on the plans you sent.`,
  };
}
