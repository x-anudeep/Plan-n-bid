import { apiClient } from '../../app/api/client';

export type QuestionKey =
  | 'company'
  | 'business'
  | 'portals'
  | 'sign_in'
  | 'trades'
  | 'team_size'
  | 'people'
  | 'multi_role'
  | 'quote_approver'
  | 'po_approval'
  | 'detailing'
  | 'customer_types'
  | 'policies'
  | 'restricted'
  | 'custom_fields';

export type Job = 'estimating' | 'project_management' | 'purchasing' | 'detailing' | 'sales';
export type StaffRole = 'admin' | 'pm' | 'estimator' | 'purchasing' | 'detailer' | 'sales';
export type BusinessKind = 'fabricator' | 'installer' | 'fabricate_install' | 'distributor';
export type FieldType = 'text' | 'number' | 'date' | 'select' | 'bool';

export type AnswerMap = {
  company: { name: string; email_domain: string };
  business: { kind: BusinessKind; manufacturing: 'in_house' | 'outside'; manufacturer_name: string | null };
  portals: { customer: boolean; supplier: false };
  sign_in: { provider: 'microsoft' | 'google' | 'none'; email_link: boolean };
  trades: { keys: string[]; other: string[] };
  team_size: Record<Job, number>;
  people: { people: { name: string; email?: string | null; job: Job }[] };
  multi_role: { people: { name: string; roles: StaffRole[] }[] };
  quote_approver: { role: 'admin' | 'pm' | 'sales' | 'estimator' };
  po_approval: { role: 'admin' | 'pm' | 'purchasing'; limit: number };
  detailing: { mode: 'in_house' | 'outside' };
  customer_types: { types: string[] };
  policies: { quotation_validity_days: number; upload_limit_mb: number };
  restricted: { takes_restricted: boolean; allowed_roles: StaffRole[] };
  custom_fields: { fields: { label: string; type: FieldType; options?: string[]; required: boolean }[] };
};
export type Answers = { [K in QuestionKey]?: AnswerMap[K] };

export type Question = { key: QuestionKey; group: string; title: string; help: string; optional?: boolean; answer: unknown };
export type Group = { key: string; label: string; question_keys: QuestionKey[] };

export type OnboardingState = {
  status: 'not_started' | 'in_progress' | 'applied';
  version: number;
  groups: Group[];
  questions: Question[];
  next_key: QuestionKey | null;
  complete: boolean;
};

export type Seat = { name: string | null; email: string | null; role_keys: string[] };
export type TenantConfig = {
  tenant: { name: string | null; email_domain: string | null; sso_provider: 'microsoft' | 'google' | null; email_link_enabled: boolean };
  roles: { key: string; label: string; is_system: boolean; enabled: boolean }[];
  permissions: Record<string, string[]>;
  trades: { key: string; label: string; enabled: boolean }[];
  seats: Seat[];
  settings: Record<string, unknown>;
  custom_fields: { key: string; label: string; type: string; options: string[] | null; required: boolean }[];
};
export type ConfigDiff = {
  first_apply: boolean;
  tenant: { field: string; from: unknown; to: unknown }[];
  roles: { added: string[]; enabled: string[]; disabled: string[]; kept_in_use: { key: string; users: number }[] };
  permissions: { granted: { role: string; permission: string }[]; revoked: { role: string; permission: string }[] };
  seats: { new: Seat[]; unchanged: Seat[]; removed: Seat[]; existing_users: Seat[] };
  trades: { added: string[]; enabled: string[]; disabled: string[] };
  settings: { key: string; from: unknown; to: unknown }[];
  custom_fields: { added: string[]; changed: string[] };
  has_changes: boolean;
};
export type Preview = { config: TenantConfig; diff: ConfigDiff; missing: QuestionKey[]; ready: boolean };
export type ApplyResult = { applied: true; diff: ConfigDiff; invites: { sent: string[]; linked: string[]; failed: { email: string; message: string }[] } };

const staff = apiClient.staff;
export const onboardingApi = {
  get: () => staff.get<OnboardingState>('/onboarding'),
  save: <K extends QuestionKey>(key: K, answer: AnswerMap[K]) =>
    staff.put<{ key: K; answer: AnswerMap[K]; status: string }>(`/onboarding/answers/${key}`, { answer }),
  preview: () => staff.get<Preview>('/onboarding/preview'),
  apply: () => staff.post<ApplyResult>('/onboarding/apply'),
};
