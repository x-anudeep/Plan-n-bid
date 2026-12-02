import { apiClient } from '../../app/api/client';

/** Never redirect on 401 from these: a 401 here means "link/code didn't work". */
const quiet = { redirectOn401: false } as const;

export type InviteInfo = {
  email: string;
  tenant: { name: string };
  roles: string[];
  role_labels: string[];
  invited_by: string | null;
  invited_at: string;
  expires_at: string;
};

export type Persona =
  | 'general_contractor'
  | 'erector_fabricator'
  | 'owner_developer'
  | 'architect_engineer'
  | 'subcontractor_other'
  | 'other';

export const PERSONAS: { value: Persona; label: string }[] = [
  { value: 'general_contractor', label: 'General contractor' },
  { value: 'erector_fabricator', label: 'Steel erector or fabricator' },
  { value: 'owner_developer', label: 'Owner or developer' },
  { value: 'architect_engineer', label: 'Architect or engineer' },
  { value: 'subcontractor_other', label: 'Subcontractor, other trade' },
  { value: 'other', label: 'Something else' },
];

export type VerifyResult = {
  user: { id: string; email: string; name: string };
  company: { id: string; name: string };
  is_new: boolean;
};

export const authApi = {
  // staff
  sendLink: (email: string, createWorkspace = false) =>
    apiClient.staff.post<void>('/auth/email-link', createWorkspace ? { email, create_workspace: true } : { email }, quiet),
  consumeLink: (token: string) => apiClient.staff.post<unknown>('/auth/email-link/consume', { token }, quiet),
  lookupInvite: (token: string) => apiClient.staff.post<InviteInfo>('/auth/invite/lookup', { token }, quiet),
  acceptInvite: (token: string, name?: string) =>
    apiClient.staff.post<unknown>('/auth/accept-invite', name ? { token, name } : { token }, quiet),

  // customer
  fabricator: () => apiClient.customer.get<{ name: string; slug: string; customer_portal?: boolean }>('/auth/tenant', quiet),
  customerSignup: (email: string, persona: Persona) => apiClient.customer.post<void>('/auth/signup', { email, persona }, quiet),
  customerLogin: (email: string) => apiClient.customer.post<void>('/auth/login', { email }, quiet),
  verifyCode: (email: string, code: string) => apiClient.customer.post<VerifyResult>('/auth/verify', { email, code }, quiet),
  resendCode: (email: string) => apiClient.customer.post<void>('/auth/resend-code', { email }, quiet),
};

/** Client-side email checks (the server checks again). */
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const isPersonal = (email: string) => /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|gmx)\./i.test(email);

export function emailHint(email: string, personalHint: string): string | null {
  if (!email) return null;
  if (!EMAIL_RE.test(email.trim())) return 'Enter an email like you@company.com.';
  if (isPersonal(email.trim())) return personalHint;
  return null;
}
