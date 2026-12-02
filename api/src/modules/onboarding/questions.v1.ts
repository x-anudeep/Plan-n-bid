/**
 * Onboarding questionnaire, version 1. Versioned data: to change a question, add
 * questions.v2.ts and bump QUESTIONS_VERSION; stored answers keep their version.
 */
import { z } from 'zod';

export const QUESTIONS_VERSION = 1;

/** Jobs asked about in question 4, and the role each one turns into. */
export const JOBS = {
  estimating: 'estimator',
  project_management: 'pm',
  purchasing: 'purchasing',
  detailing: 'detailer',
  sales: 'sales',
} as const;
export type Job = keyof typeof JOBS;
export const STAFF_ROLE_KEYS = ['admin', 'pm', 'estimator', 'purchasing', 'detailer', 'sales'] as const;
const staffRole = z.enum(STAFF_ROLE_KEYS);

export const TRADE_KEYS = ['stairs', 'railings', 'windows', 'ladders', 'misc_metals'] as const;
export const CUSTOMER_TYPES = ['gc', 'erector', 'owner', 'architect_engineer', 'other'] as const;
export const FIELD_TYPES = ['text', 'number', 'date', 'select', 'bool'] as const;
export const BUSINESS_KINDS = ['fabricator', 'installer', 'fabricate_install', 'distributor'] as const;

const personName = z.string().trim().min(1, 'Enter a name.').max(120);
const email = z.email('Enter a valid work email.').transform((s) => s.toLowerCase());
const count = z.number().int().min(0, 'Use 0 or more.').max(500, 'That is a lot of people. Use 500 or fewer.');

export const answerSchemas = {
  company: z.object({
    name: z.string().trim().min(1, 'Enter your company name.').max(200),
    email_domain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter a domain like usstair.com.'),
  }),
  business: z
    .object({
      kind: z.enum(BUSINESS_KINDS),
      manufacturing: z.enum(['in_house', 'outside']),
      manufacturer_name: z.string().trim().max(120).nullable().default(null),
    })
    .refine((b) => b.manufacturing !== 'outside' || Boolean(b.manufacturer_name), {
      message: 'Name the shop that manufactures for you.',
      path: ['manufacturer_name'],
    }),
  portals: z.object({
    customer: z.boolean(),
    // Reserved: suppliers only appear through bids (not built yet), so this stays off.
    supplier: z.literal(false).default(false),
  }),
  sign_in: z.object({
    provider: z.enum(['microsoft', 'google', 'none']),
    email_link: z.boolean().default(true),
  }),
  trades: z.object({
    keys: z.array(z.enum(TRADE_KEYS)).max(TRADE_KEYS.length),
    other: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  }),
  team_size: z.object(Object.fromEntries(Object.keys(JOBS).map((j) => [j, count])) as Record<Job, typeof count>),
  people: z.object({
    people: z
      .array(z.object({ name: personName, email: email.nullable().optional(), job: z.enum(Object.keys(JOBS) as [Job, ...Job[]]) }))
      .max(500),
  }),
  multi_role: z.object({
    people: z.array(z.object({ name: personName, roles: z.array(staffRole).min(2, 'Pick at least two jobs.') })).max(500),
  }),
  quote_approver: z.object({ role: z.enum(['admin', 'pm', 'sales', 'estimator']) }),
  po_approval: z.object({
    role: z.enum(['admin', 'pm', 'purchasing']),
    limit: z.number().min(0).max(100_000_000),
  }),
  detailing: z.object({ mode: z.enum(['in_house', 'outside']) }),
  customer_types: z.object({ types: z.array(z.enum(CUSTOMER_TYPES)).min(1, 'Pick at least one.') }),
  policies: z.object({
    quotation_validity_days: z.number().int().min(1).max(365),
    upload_limit_mb: z.number().int().min(1).max(2000),
  }),
  restricted: z.object({
    takes_restricted: z.boolean(),
    allowed_roles: z.array(staffRole).default([]),
  }),
  custom_fields: z.object({
    fields: z
      .array(
        z
          .object({
            label: z.string().trim().min(1, 'Name the field.').max(60),
            type: z.enum(FIELD_TYPES),
            options: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
            required: z.boolean().default(false),
          })
          .refine((f) => f.type !== 'select' || (f.options?.length ?? 0) > 0, { message: 'A list field needs options.', path: ['options'] }),
      )
      .max(30),
  }),
} as const;

export type QuestionKey = keyof typeof answerSchemas;
export type Answers = { [K in QuestionKey]?: z.infer<(typeof answerSchemas)[K]> };

export type Question = { key: QuestionKey; group: string; title: string; help: string; optional?: boolean };

/** In order. `group` is the wizard step. */
export const QUESTIONS: Question[] = [
  { key: 'company', group: 'company', title: 'Company name and email domain', help: 'Your people sign in with this email domain.' },
  { key: 'business', group: 'company', title: 'What does your company do, and who manufactures?', help: 'Sets up your workspace for how you work. You can change it later.', optional: true },
  { key: 'portals', group: 'portals', title: 'Which portals will you use?', help: 'Your staff app is always on. The customer portal lets customers sign up, send plans and see quotations.', optional: true },
  { key: 'sign_in', group: 'sign_in', title: 'Do your staff use Microsoft 365 or Google Workspace?', help: 'They can sign in with it. Email sign-in links work too.' },
  { key: 'trades', group: 'trades', title: 'Which trades do you price?', help: 'Sets the trade list and price-scope options on projects.' },
  { key: 'team_size', group: 'team', title: 'Which jobs exist in your company, and how many people do each?', help: 'Count a person under each job they do.' },
  { key: 'people', group: 'people', title: 'Names and work emails for each person', help: 'Optional now. We invite everyone with an email when you apply.', optional: true },
  { key: 'multi_role', group: 'people', title: 'Does anyone do more than one job? Who?', help: 'They get one login with several roles.', optional: true },
  { key: 'quote_approver', group: 'approvals', title: 'Who approves quotations before they are sent?', help: 'Only this role (and admins) can send quotations.' },
  { key: 'po_approval', group: 'approvals', title: 'Who approves purchase orders, and above what amount?', help: 'Orders above the amount need this role.' },
  { key: 'detailing', group: 'approvals', title: 'Is detailing done in-house or by an outside firm?', help: 'In-house detailing adds a Detailer role.' },
  { key: 'customer_types', group: 'customers', title: 'Who are your customers?', help: 'Used for customer types on projects and in the portal.' },
  { key: 'policies', group: 'policies', title: 'How long is a quotation valid? Max upload size?', help: 'You can change these later.' },
  { key: 'restricted', group: 'policies', title: 'Do you take restricted or government projects? Who may open their files?', help: 'Only these roles can open files on restricted projects.' },
  { key: 'custom_fields', group: 'custom_fields', title: 'Any extra fields you track on every project?', help: 'For example "Bonding required" (yes/no) or "GC project number" (text).', optional: true },
];

export const GROUPS: { key: string; label: string }[] = [
  { key: 'company', label: 'Company' },
  { key: 'portals', label: 'Portals' },
  { key: 'sign_in', label: 'Sign-in' },
  { key: 'trades', label: 'Trades' },
  { key: 'team', label: 'Team' },
  { key: 'people', label: 'People' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'customers', label: 'Customers' },
  { key: 'policies', label: 'Policies' },
  { key: 'custom_fields', label: 'Custom fields' },
];

export const isQuestionKey = (k: string): k is QuestionKey => Object.hasOwn(answerSchemas, k);
