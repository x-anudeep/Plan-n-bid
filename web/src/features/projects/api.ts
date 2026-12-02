import { apiClient } from '../../app/api/client';

export const STAGES = ['new', 'takeoff', 'estimate', 'quotation_sent', 'revision_requested', 'awarded', 'lost'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  new: 'New',
  takeoff: 'Takeoff',
  estimate: 'Estimate',
  quotation_sent: 'Quotation sent',
  revision_requested: 'Revision requested',
  awarded: 'Awarded',
  lost: 'Lost',
};

export type Ref = { id: string; name: string };

export type Project = {
  id: string;
  number: string;
  name: string;
  customer: Ref | null;
  customer_company_id: string | null;
  contact_name: string | null;
  contact_email: string | null;
  job_site: string | null;
  due_at: string | null;
  trade: string | null;
  price_scope: string[];
  delegated_design: boolean;
  restricted: 'yes' | 'no' | 'not_sure';
  source: 'portal' | 'email' | 'staff';
  stage: Stage;
  estimator_id: string | null;
  estimator: Ref | null;
  received_at: string;
  value: number | null;
  value_is_estimate: boolean;
  open_items: number;
  next_step: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type ProjectCounts = { total: number; unassigned: number; by_stage: Record<Stage, number> };
export type ProjectPage = { items: Project[]; next_cursor: string | null; counts?: ProjectCounts };

export type ProjectFilters = {
  q?: string;
  stage?: Stage[];
  estimator?: string; // 'me' | 'unassigned' | user id
  cursor?: string;
  limit?: number;
};

export type Estimator = { id: string; name: string; email: string; roles: string[]; open_count: number };

export type Home = {
  counts: {
    new_unassigned: number;
    due_this_week: number;
    waiting_on_customer: number;
    quoted_awaiting_value: number;
    accepted_30d_count: number;
    accepted_30d_value: number;
  };
  assign: Project[];
  estimators: Estimator[];
};

export type Customer = { id: string; name: string; email_domain: string | null; persona: string | null; project_count: number };

export type ProjectInput = Partial<{
  name: string;
  customer_company_id: string | null;
  contact_name: string | null;
  contact_email: string | null;
  job_site: string | null;
  due_at: string | null;
  trade: string | null;
  price_scope: string[];
  delegated_design: boolean;
  restricted: 'yes' | 'no' | 'not_sure';
  stage: Stage;
  estimator_id: string | null;
  next_step: string | null;
  custom_fields: Record<string, unknown>;
}>;

export type CustomFieldDef = {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'bool';
  options: string[] | null;
  required: boolean;
};

/** GET /projects/options: what the New project screen offers (from onboarding). */
export type ProjectOptions = {
  trades: { key: string; label: string }[];
  price_scope_options: Record<string, string[]>;
  custom_fields: CustomFieldDef[];
  customer_personas: string[];
  upload_limit_mb: number;
};

export type ProjectFile ={ id: string; kind: string; file_name: string; size_bytes: number; version: number; status: string; created_at: string };

const staff = apiClient.staff;

export const projectsApi = {
  list: (f: ProjectFilters, signal?: AbortSignal) => staff.get<ProjectPage>('/projects', { query: f, signal }),
  get: (id: string) => staff.get<Project>(`/projects/${id}`),
  update: (id: string, input: ProjectInput) => staff.patch<Project>(`/projects/${id}`, input),
  assign: (id: string, estimatorId: string | null) => staff.patch<Project>(`/projects/${id}`, { estimator_id: estimatorId }),
  create: (input: ProjectInput & { name: string }) => staff.post<Project>('/projects', input),
  home: () => staff.get<Home>('/home'),
  options: () => staff.get<ProjectOptions>('/projects/options'),
  estimators: () => staff.get<Estimator[]>('/estimators'),
  customers: (q: string, signal?: AbortSignal) => staff.get<{ items: Customer[] }>('/customers', { query: { q }, signal }),
  createCustomer: (input: { name: string; email_domain?: string | null; persona?: string | null }) =>
    staff.post<Customer>('/customers', input),
  uploadFile: (projectId: string, file: File, kind = 'drawings') => {
    const form = new FormData();
    form.append('kind', kind); // fields before the file
    form.append('file', file);
    return staff.post<ProjectFile>(`/projects/${projectId}/files`, form);
  },
  notifyCustomer: (projectId: string, message?: string) =>
    staff.post<{ sent: boolean; to: string }>(`/projects/${projectId}/notify-customer`, message ? { message } : {}),
  /** Downloads the CSV for the current filters. */
  async exportCsv(f: Omit<ProjectFilters, 'cursor' | 'limit'>) {
    const res = await staff.raw('GET', '/projects/export', undefined, { query: f });
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'projects.csv';
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
