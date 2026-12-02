-- 0002_onboarding: answers and the config rows onboarding generates (README §5.1).
-- Customization is data, not schema: every company uses these same tables.

CREATE TABLE onboarding_answers (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  question_key text NOT NULL,
  answer jsonb NOT NULL,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  answered_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, question_key),
  FOREIGN KEY (tenant_id, answered_by) REFERENCES users (tenant_id, id)
);

CREATE TABLE tenant_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key)
);

CREATE TABLE planned_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text,
  email text CHECK (email IS NULL OR email = lower(email)),
  role_keys text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'invited', 'skipped')),
  invite_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, invite_id) REFERENCES invites (tenant_id, id)
);
CREATE INDEX planned_seats_tenant ON planned_seats (tenant_id, status);

CREATE TABLE custom_field_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  entity text NOT NULL DEFAULT 'project' CHECK (entity IN ('project')),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL,
  type text NOT NULL CHECK (type IN ('text', 'number', 'date', 'select', 'bool')),
  options jsonb,
  required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entity, key)
);

-- History of applies; the last one is the baseline for the diff on re-apply.
CREATE TABLE onboarding_applies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  config jsonb NOT NULL,
  applied_by uuid,
  applied_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, applied_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX onboarding_applies_tenant ON onboarding_applies (tenant_id, applied_at DESC);
