import type { ProjectType, Role } from '../../lib/api';

/** Answers stored in `profiles.data` (role-specific; admins read them before approving). */
export type OnboardingData = {
  /** client: what they plan to build; vendor: what they quote. */
  project_types?: ProjectType[];
  /** supplier: what they sell. */
  materials?: string[];
  service_area?: string;
  website?: string;
  license_number?: string;
};

export const MATERIALS = ['Glass', 'Aluminum', 'Steel', 'Wood', 'Vinyl', 'Hardware', 'Sealants'];

export type FieldRules = {
  companyRequired: boolean;
  typesLabel: string | null;
  typesRequired: boolean;
  materials: boolean;
  serviceArea: string | null;
  license: boolean;
};

export const RULES: Record<Exclude<Role, 'admin'>, FieldRules> = {
  client: { companyRequired: false, typesLabel: 'What are you planning?', typesRequired: false, materials: false, serviceArea: 'City or region of the project', license: false },
  vendor: { companyRequired: true, typesLabel: 'What do you quote?', typesRequired: true, materials: false, serviceArea: 'Where do you work?', license: true },
  supplier: { companyRequired: true, typesLabel: null, typesRequired: false, materials: true, serviceArea: 'Where do you deliver?', license: false },
};
