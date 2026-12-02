-- 0001_core: tenants, staff users, roles and permissions, sign-in (links, invites,
-- sessions, codes), customers, projects, files, activity, audit (README §5.1).
--
-- Rules baked into the schema:
--   * every business table has id, tenant_id, created_at, updated_at
--   * every enum is a CHECK constraint
--   * child rows point at parents through (tenant_id, id), so a row can never
--     reference a row from another tenant
--   * only hashes of tokens and codes are stored

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------- tenants

CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  email_domain text CHECK (email_domain IS NULL OR email_domain = lower(email_domain)),
  sso_provider text CHECK (sso_provider IN ('microsoft', 'google')),
  email_link_enabled boolean NOT NULL DEFAULT true,
  onboarding_status text NOT NULL DEFAULT 'not_started'
    CHECK (onboarding_status IN ('not_started', 'in_progress', 'applied')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------ staff users

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  email text NOT NULL CHECK (email = lower(email) AND email LIKE '%_@_%'),
  name text NOT NULL DEFAULT '',
  sign_in_method text NOT NULL DEFAULT 'email_link' CHECK (sign_in_method IN ('sso', 'email_link')),
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'deactivated')),
  last_sign_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email),
  UNIQUE (tenant_id, id)
);

CREATE TABLE tenant_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL,
  is_system boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key)
);

-- One person may hold several roles.
CREATE TABLE user_roles (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL,
  role_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_key),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_key) REFERENCES tenant_roles (tenant_id, key)
);

CREATE TABLE role_permissions (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  role_key text NOT NULL,
  permission text NOT NULL CHECK (permission IN (
    'projects.manage', 'takeoff_estimate', 'quotations.send', 'bids_pos',
    'detailing_receiving', 'prices.view', 'team.manage')),
  allowed boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, role_key, permission),
  FOREIGN KEY (tenant_id, role_key) REFERENCES tenant_roles (tenant_id, key)
);

-- ------------------------------------------------- sign-in: staff

CREATE TABLE invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  email text NOT NULL CHECK (email = lower(email)),
  role_keys text[] NOT NULL DEFAULT '{}' CHECK (cardinality(role_keys) > 0),
  invited_by uuid,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, invited_by) REFERENCES users (tenant_id, id),
  CHECK (accepted_at IS NULL OR cancelled_at IS NULL)
);
-- At most one open invite per email per tenant (createInvite refreshes it instead).
CREATE UNIQUE INDEX invites_one_open ON invites (tenant_id, email)
  WHERE accepted_at IS NULL AND cancelled_at IS NULL;

-- Emailed sign-in links. tenant_id is null while creating a workspace.
CREATE TABLE login_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id),
  email text NOT NULL CHECK (email = lower(email)),
  purpose text NOT NULL CHECK (purpose IN ('sign_in', 'create_workspace')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((purpose = 'create_workspace') = (tenant_id IS NULL))
);
CREATE INDEX login_links_email ON login_links (email, created_at);

-- ------------------------------------------------------------ customers

CREATE TABLE customer_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text NOT NULL,
  email_domain text CHECK (email_domain IS NULL OR email_domain = lower(email_domain)),
  -- Free text: staff may file a company under their own label (onboarding customer types).
  persona text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
-- A company is matched by email domain within the tenant.
CREATE UNIQUE INDEX customer_companies_domain ON customer_companies (tenant_id, email_domain)
  WHERE email_domain IS NOT NULL;

CREATE TABLE customer_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  customer_company_id uuid NOT NULL,
  email text NOT NULL CHECK (email = lower(email) AND email LIKE '%_@_%'),
  name text NOT NULL DEFAULT '',
  persona text CHECK (persona IN ('general_contractor', 'erector_fabricator', 'owner_developer',
                                  'architect_engineer', 'subcontractor_other', 'other')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'disabled')),
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_company_id) REFERENCES customer_companies (tenant_id, id)
);

-- 6-digit customer codes: salted hash only, 10 minutes, 5 attempts, single use.
CREATE TABLE auth_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  email text NOT NULL CHECK (email = lower(email)),
  purpose text NOT NULL DEFAULT 'login' CHECK (purpose IN ('signup', 'login')),
  persona text CHECK (persona IN ('general_contractor', 'erector_fabricator', 'owner_developer',
                                  'architect_engineer', 'subcontractor_other', 'other')),
  code_salt text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_codes_email ON auth_codes (tenant_id, email, created_at);

-- ---------------------------------------------------------- sessions

-- Session token lives in an httpOnly cookie; only its SHA-256 is stored.
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  subject_type text NOT NULL CHECK (subject_type IN ('staff', 'customer')),
  subject_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_subject ON sessions (tenant_id, subject_type, subject_id) WHERE revoked_at IS NULL;

-- ------------------------------------------------------------- projects

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  number text NOT NULL,
  name text NOT NULL,
  customer_company_id uuid,
  contact_name text,
  contact_email text,
  job_site text,
  due_at timestamptz,
  trade text,
  price_scope text[] NOT NULL DEFAULT '{}',
  delegated_design boolean NOT NULL DEFAULT false,
  restricted text NOT NULL DEFAULT 'no' CHECK (restricted IN ('yes', 'no', 'not_sure')),
  source text NOT NULL DEFAULT 'staff' CHECK (source IN ('portal', 'email', 'staff')),
  stage text NOT NULL DEFAULT 'new'
    CHECK (stage IN ('new', 'takeoff', 'estimate', 'quotation_sent', 'revision_requested', 'awarded', 'lost')),
  estimator_id uuid,
  received_at timestamptz NOT NULL DEFAULT now(),
  quoted_value numeric(14, 2) CHECK (quoted_value IS NULL OR quoted_value >= 0),
  value_is_estimate boolean NOT NULL DEFAULT false,
  open_items int NOT NULL DEFAULT 0 CHECK (open_items >= 0),
  next_step text,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_company_id) REFERENCES customer_companies (tenant_id, id),
  FOREIGN KEY (tenant_id, estimator_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX projects_tenant_due ON projects (tenant_id, due_at, id);
CREATE INDEX projects_tenant_stage ON projects (tenant_id, stage);
CREATE INDEX projects_tenant_estimator ON projects (tenant_id, estimator_id);
CREATE INDEX projects_name_trgm ON projects USING gin (lower(name) gin_trgm_ops);
CREATE INDEX projects_number_trgm ON projects USING gin (lower(number) gin_trgm_ops);

CREATE TABLE project_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  project_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'drawings' CHECK (kind IN ('drawings', 'spec', 'addendum', 'other')),
  file_name text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  storage_key text NOT NULL,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  status text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('pending', 'uploaded', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id)
);
CREATE INDEX project_files_project ON project_files (tenant_id, project_id);

CREATE TABLE activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  project_id uuid,
  actor_id uuid,
  verb text NOT NULL,
  detail jsonb,
  at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id)
);
CREATE INDEX activity_tenant_at ON activity (tenant_id, at DESC);
CREATE INDEX activity_project ON activity (tenant_id, project_id, at DESC);

CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  actor_type text NOT NULL CHECK (actor_type IN ('staff', 'customer', 'system')),
  actor_id uuid,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  before jsonb,
  after jsonb,
  at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_tenant_at ON audit_log (tenant_id, at DESC);

-- tenant_id lookups for the tables not covered above
CREATE INDEX users_tenant ON users (tenant_id);
CREATE INDEX user_roles_tenant ON user_roles (tenant_id, role_key);
CREATE INDEX invites_tenant ON invites (tenant_id);
CREATE INDEX customer_users_company ON customer_users (tenant_id, customer_company_id);
