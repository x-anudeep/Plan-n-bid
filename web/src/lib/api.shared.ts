// Types, errors and permission helpers shared by the real client (api.ts) and the mock (api.mock.ts).
// No Supabase import here: mock mode must run without a project.

export type Role = "admin" | "client" | "vendor" | "supplier";
export type ProjectType = "window" | "door" | "stairs" | "glass";
export const PROJECT_TYPES: ProjectType[] = ["window", "door", "stairs", "glass"];

export interface Profile {
  id: string; email: string; role: Role; status: "pending" | "approved" | "suspended";
  permissions: string[]; full_name: string | null; company_name: string | null;
  phone: string | null; data: Record<string, unknown>; onboarded: boolean;
  created_at: string; updated_at: string;
  /** Vendors: their company and their role in it (Phase 9). */
  org_id?: string | null; org_role?: OrgRole | null;
  /** Embedded by getMyProfile for vendors. */
  org?: Pick<Org, "id" | "name" | "city"> | null;
}
/** What other users may see of a profile (embedded in lists). */
export type ProfileRef = Pick<Profile, "id" | "full_name" | "company_name">;
export type ProjectStatus = "draft" | "submitted" | "quoted" | "accepted" | "closed";
export interface Project {
  id: string; client_id: string; title: string; type: ProjectType;
  status: ProjectStatus;
  description: string | null; address: string | null; data: Record<string, unknown>;
  /** Request details (Phase 10): quotation needed by, what to price, government / restricted project. */
  due_date?: string | null; scope?: string[]; restricted?: Restricted;
  /** The vendor company the request is for (customers come by invitation). Older requests: null = every vendor. */
  org_id?: string | null;
  submitted_at: string | null; created_at: string; updated_at: string;
}
export type Restricted = "yes" | "no" | "unsure";
export const RESTRICTED_LABELS: Record<Restricted, string> = { yes: "Yes", no: "No", unsure: "Not sure" };
/** "What should we price?" choices per project type (customers can add their own). */
export const SCOPE_OPTIONS: Record<ProjectType, string[]> = {
  window: ["Windows", "Storefront", "Curtain wall", "Skylights"],
  door: ["Exterior doors", "Interior doors", "Sliding & folding doors", "Door hardware"],
  stairs: ["Stairs", "Guard & handrails", "Ladders", "Other misc. metals"],
  glass: ["Glass railings", "Shower enclosures", "Mirrors", "Storefront glass"],
};
/** A vendor company took on a request (with an estimator) or declined it (Phase 10). */
export interface ProjectVendor {
  project_id: string; org_id: string; status: "accepted" | "declined";
  estimator_id: string | null; expected_by: string | null; reason: string | null;
  decided_by: string; decided_at: string;
}
export interface ProjectMessage {
  id: string; project_id: string; org_id: string | null; author_id: string; from_client: boolean;
  kind: "message" | "change"; body: string; created_at: string;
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
  id: string; vendor_id: string; org_id?: string | null; name: string; project_type: ProjectType | null;
  currency: string; items: RateCardItem[]; is_active: boolean; created_at: string; updated_at: string;
}
export interface ProposalLine { description: string; quantity: number; unit: string; unit_price: number }
/** Proposals from one company are versions of one quotation (teammates share it). */
export const quoteKey = (p: Pick<Proposal, "vendor_id" | "org_id">) => p.org_id ?? p.vendor_id;
/** Stored in `proposals.data`. */
export interface ProposalData {
  lines?: ProposalLine[]; scope?: string; notes?: string; terms?: string;
  /** The letter on the quotation's first page, and why this company fits this project (AI can draft both). */
  cover_letter?: string; highlights?: string[];
}
/** What "Write with AI" returns; the estimator edits it before sending. */
export interface ProposalDraftText { cover_letter: string; highlights: string[]; scope: string }
export type ProposalStatus = "draft" | "sent" | "accepted" | "rejected" | "superseded" | "withdrawn" | "revision_requested";
export interface Proposal {
  id: string; project_id: string; vendor_id: string; org_id?: string | null; version_number: number;
  amount: number | null; currency: string; data: ProposalData; valid_until: string | null;
  status: ProposalStatus; decision_note?: string | null; client_reference?: string | null;
  sent_at: string | null; decided_at: string | null; created_at: string; updated_at: string;
}
export interface BidItem { item: string; quantity: number; unit?: string; spec?: string }
export type BidRequestStatus = "open" | "closed" | "awarded";
export interface BidRequest {
  id: string; project_id: string; vendor_id: string; org_id?: string | null; title: string; items: BidItem[];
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
  /** The vendor's company (its page is page 2 of the quotation). */
  org?: OrgRef | null;
};
export type ProjectListItem = Project & {
  client: ProfileRef | null;
  proposals: Pick<Proposal, "id" | "vendor_id" | "org_id" | "status" | "version_number" | "amount" | "currency" | "sent_at" | "decided_at">[];
  project_documents: Pick<ProjectDocument, "id">[];
  project_vendors?: Pick<ProjectVendor, "org_id" | "status" | "expected_by">[];
};
export type OrgRef = Pick<Org, "id" | "name" | "city" | "profile">;
export type ProjectVendorWithRefs = ProjectVendor & { org: OrgRef | null; estimator: ProfileRef | null };
export type ProjectMessageWithAuthor = ProjectMessage & { author: ProfileRef | null };
export type ProjectDetail = Project & {
  client: (ProfileRef & Pick<Profile, "email" | "phone">) | null;
  project_documents: ProjectDocument[];
  proposals: (Proposal & { vendor: ProfileRef | null; org?: OrgRef | null })[];
  project_vendors?: ProjectVendorWithRefs[];
  project_messages?: ProjectMessageWithAuthor[];
};
export type BidWithSupplier = Bid & { supplier: ProfileRef | null };
export type BidRequestWithRefs = BidRequest & {
  project: Pick<Project, "id" | "title" | "type"> | null;
  vendor: ProfileRef | null;
  bids: BidWithSupplier[];
  bid_request_suppliers: { supplier_id: string; invited_at: string; supplier: ProfileRef | null }[];
};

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

/** Passwords are optional (email codes always work); when set, at least this long. */
export const PASSWORD_MIN = 12;
/** Client-side check before calling Auth; null when fine. */
export function passwordProblem(password: string, confirm?: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (confirm !== undefined && password !== confirm) return "The two passwords don't match.";
  return null;
}

const AUTH_MESSAGES: Record<string, string> = {
  otp_disabled: "There's no account with this email yet. Sign up first.",
  signup_disabled: "There's no account with this email yet. Sign up first.",
  otp_expired: "That code is wrong or has expired. Check the latest email, or send a new code.",
  over_email_send_rate_limit: "We’ve hit the limit on sign-in emails for now (a few per hour). If you set a password, sign in with it on the Password tab. Otherwise try again in up to an hour, or use the last code or link you received.",
  over_request_rate_limit: "Too many attempts. Wait a minute, then try again.",
  email_address_invalid: "Enter a valid email address, like you@company.com.",
  email_address_not_authorized: "We can't send email to this address. Use a different one.",
  user_banned: "This account has been blocked. Contact an admin.",
  invalid_credentials: "Wrong email or password. No password yet? Use “Email link”, then set one from your account menu.",
  weak_password: `Choose a stronger password: at least ${PASSWORD_MIN} characters, and not a common one.`,
  same_password: "That's already your password. Choose a new one.",
  reauthentication_needed: "For security, sign in again with an email code, then set your password.",
  email_not_confirmed: "Confirm your email first: sign in with an email code.",
  session_missing: "This link has expired or was already used. Ask for a new password reset link.",
};
/** Supabase Auth errors → readable sign-in messages. */
export function toAuthError(e: unknown): ApiError {
  const err = (e ?? {}) as { message?: string; code?: string; status?: number };
  const msg = err.message ?? "";
  const code = err.code ?? null;
  if (code && AUTH_MESSAGES[code]) return new ApiError(AUTH_MESSAGES[code], code, msg);
  if (/signups not allowed/i.test(msg)) return new ApiError(AUTH_MESSAGES.otp_disabled!, "otp_disabled", msg);
  if (/token has expired|invalid/i.test(msg) && /otp|token/i.test(msg)) return new ApiError(AUTH_MESSAGES.otp_expired!, "otp_expired", msg);
  if (/auth session missing/i.test(msg)) return new ApiError(AUTH_MESSAGES.session_missing!, "session_missing", msg);
  if (/invalid login credentials/i.test(msg)) return new ApiError(AUTH_MESSAGES.invalid_credentials!, "invalid_credentials", msg);
  if (err.status === 429) return new ApiError(AUTH_MESSAGES.over_request_rate_limit!, "rate_limit", msg);
  return toApiError(e);
}

// ---------- vendor teams (Phase 9) ----------
export type OrgRole = "admin" | "pm" | "purchasing" | "drafter";
export const ORG_ROLES: OrgRole[] = ["admin", "pm", "purchasing", "drafter"];
export const ORG_ROLE_LABELS: Record<OrgRole, string> = { admin: "Admin", pm: "PM / estimator", purchasing: "Purchasing", drafter: "Drafter" };
/** The company page shown as page 2 of every quotation ("Why <company>"). */
export interface OrgProfile {
  about?: string;
  stats?: { value: string; label: string }[];
  certifications?: string[];
  products?: string[];
  differentiators?: { title: string; text: string }[];
  projects?: { name: string; year?: string; scope?: string }[];
  warranty?: string;
  safety?: string;
}
export interface Org {
  id: string; name: string; city: string | null; profile: OrgProfile;
  /** Team permission matrix; a missing role uses ORG_ROLE_DEFAULTS. Admin always has everything. */
  role_permissions: Partial<Record<Exclude<OrgRole, "admin">, string[]>>;
  created_at: string; updated_at: string;
}
/** Admin's list of vendor companies (workspaces). */
export interface AdminOrg {
  id: string; name: string; city: string | null; created_at: string;
  members: number; active_members: number; admins: string[]; open_invites: number;
}
export interface TeamMember {
  id: string; email: string; full_name: string | null; org_role: OrgRole; status: Profile["status"];
  permissions: string[]; last_sign_in_at: string | null; created_at: string;
}
export interface OrgInvite {
  id: string; org_id: string; email: string; org_role: OrgRole; invited_by: string | null;
  created_at: string; expires_at: string; accepted_at: string | null; accepted_by: string | null; revoked_at: string | null;
}
/** An open invite for the signed-in user's email. */
export interface MyOrgInvite {
  id: string; org_id: string; org_name: string; org_role: OrgRole; invited_by_name: string | null; created_at: string; expires_at: string;
}
/** Rows of the Team page's permission matrix, and the database permissions each one grants. */
export const TEAM_CAPABILITIES: { key: string; label: string; perms: string[] }[] = [
  { key: "assign", label: "Create and assign projects", perms: ["project.assign"] },
  { key: "estimate", label: "Takeoff and estimate", perms: ["estimate.manage", "ratecard.manage"] },
  { key: "quote", label: "Send quotations", perms: ["proposal.create"] },
  { key: "buy", label: "Bids and purchase orders", perms: ["bid_request.create", "po.manage"] },
  { key: "field", label: "Field measure and receiving", perms: ["field.manage"] },
  { key: "prices", label: "See prices and margins", perms: ["prices.view"] },
  { key: "team", label: "Invite people, change roles", perms: ["team.manage"] },
];
const sorted = (a: string[]) => [...a].sort();
/** Same as the database's org_role_default_perms. */
export const ORG_ROLE_DEFAULTS: Record<OrgRole, string[]> = {
  admin: sorted(["bid_request.create", "estimate.manage", "field.manage", "po.manage", "prices.view", "project.assign", "proposal.create", "ratecard.manage", "team.manage"]),
  pm: sorted(["bid_request.create", "estimate.manage", "field.manage", "po.manage", "prices.view", "project.assign", "proposal.create", "ratecard.manage"]),
  purchasing: sorted(["bid_request.create", "field.manage", "po.manage", "prices.view"]),
  drafter: ["field.manage"],
};
/** Permissions a team role has in this company (the matrix, or the defaults). */
export function rolePerms(org: Pick<Org, "role_permissions"> | null | undefined, role: OrgRole): string[] {
  if (role === "admin") return ORG_ROLE_DEFAULTS.admin;
  return sorted(org?.role_permissions?.[role] ?? ORG_ROLE_DEFAULTS[role]);
}

// ---------- permissions ----------
export const can = (p: Profile | null, perm: string) =>
  !!p && p.status === "approved" && (p.role === "admin" || p.permissions.includes(perm));
export const ROLE_PERMISSIONS: Record<Exclude<Role, "admin">, string[]> = {
  client: ["project.submit"],
  // A newly approved vendor is the admin of their own company.
  vendor: ORG_ROLE_DEFAULTS.admin,
  supplier: ["bid.submit"],
};

/** Supplier: the five project fields they may see, for projects behind bid requests they're invited to. */
export type SupplierProject = Pick<Project, "id" | "title" | "type" | "address" | "description">;

// ---------- takeoff & estimate (Phase 11) ----------
export type TakeoffCategory = "window" | "door" | "storefront" | "frame" | "hardware" | "glass" | "stairs" | "railing" | "other";
export const TAKEOFF_CATEGORIES: TakeoffCategory[] = ["window", "door", "storefront", "frame", "hardware", "glass", "stairs", "railing", "other"];
export const TAKEOFF_CATEGORY_LABELS: Record<TakeoffCategory, string> = {
  window: "Windows", door: "Doors", storefront: "Storefront", frame: "Frames", hardware: "Hardware",
  glass: "Glass", stairs: "Stairs", railing: "Railings", other: "Other",
};
/** ai = read by AI, not checked yet; review = AI wasn't sure; ok = checked or typed by a person. */
export type TakeoffStatus = "ai" | "review" | "ok";
/** One thing a vendor company will price on a project. Private to the company. */
export interface TakeoffLine {
  id: string; project_id: string; org_id: string; position: number;
  tag: string | null; category: TakeoffCategory; description: string;
  quantity: number; unit: string; width_in: number | null; height_in: number | null;
  location: string | null; note: string | null;
  source: "ai" | "manual"; document_id: string | null; status: TakeoffStatus; included: boolean;
  created_by: string | null; created_at: string; updated_at: string;
}
export type TakeoffLineInput = Pick<TakeoffLine, "description"> &
  Partial<Pick<TakeoffLine, "tag" | "category" | "quantity" | "unit" | "width_in" | "height_in" | "location" | "note" | "status" | "included" | "position">>;
export type CostKind = "material" | "labor" | "equipment" | "sub";
export const COST_KINDS: CostKind[] = ["material", "labor", "equipment", "sub"];
export const COST_KIND_LABELS: Record<CostKind, string> = { material: "Material", labor: "Labor", equipment: "Equipment", sub: "Subcontract" };
/** A cost in the build-up of one takeoff line: per_unit of `unit` for each measured unit of the line, plus waste. */
export interface EstimateComponent {
  id: string; line_id: string; org_id: string; position: number; kind: CostKind; name: string;
  per_unit: number; waste_pct: number; unit: string; unit_cost: number;
}
export type EstimateComponentInput = Pick<EstimateComponent, "line_id" | "kind" | "name" | "per_unit" | "waste_pct" | "unit" | "unit_cost">;
export interface EstimateSettings { overhead_pct: number; margin_pct: number; labor_rate: number }
export interface Estimate extends EstimateSettings {
  project_id: string; org_id: string; updated_by: string | null; updated_at: string;
}
export const DEFAULT_ESTIMATE: EstimateSettings = { overhead_pct: 12, margin_pct: 18, labor_rate: 85 };

// ---------- customers by invitation ----------
export interface CustomerInvite {
  id: string; org_id: string; email: string; name: string | null; message: string | null; invited_by: string | null;
  created_at: string; expires_at: string; accepted_at: string | null; accepted_by: string | null; revoked_at: string | null;
}
/** The invite link page (works signed out). */
export interface CustomerInviteInfo {
  org_name: string; org_city: string | null; from_name: string; email: string; name: string | null; message: string | null;
  state: "open" | "accepted" | "withdrawn" | "expired";
}
export interface MyCustomerInvite { id: string; org_id: string; org_name: string; from_name: string; message: string | null; created_at: string }
/** A vendor company that invited me (customers send requests to these). */
export interface MyVendor { org_id: string; created_at: string; org: OrgRef | null }
export interface OrgCustomer {
  id: string; email: string; full_name: string | null; company_name: string | null; status: Profile["status"];
  joined_at: string; requests: number; open_requests: number;
}
