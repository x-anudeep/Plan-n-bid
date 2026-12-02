-- STAND-IN for Person A's seed (PR #1). Ids match web/src/app/mock/seed.ts.
-- Tenant 1: U.S. Stair (onboarded). Tenant 2: Second Tenant Co. (isolation tests). Tenant 3: NewCo Metals (not onboarded).

INSERT INTO tenants (id, name, slug, email_domain, onboarding_status, settings) VALUES
  ('00000000-0000-4000-a000-000000000001', 'U.S. Stair', 'us-stair', 'usstair.test', 'applied', '{"upload_limit_mb": 50, "quotation_validity_days": 30}'),
  ('00000000-0000-4000-a000-000000000002', 'Second Tenant Co.', 'second-tenant', 'second.test', 'applied', '{}'),
  ('00000000-0000-4000-a000-000000000003', 'NewCo Metals', 'newco', 'newco.test', 'not_started', '{}');

INSERT INTO tenant_roles (tenant_id, key, label, is_system)
SELECT t.id, r.key, r.label, r.key IN ('admin', 'supplier')
FROM tenants t
CROSS JOIN (VALUES ('admin', 'Admin'), ('pm', 'Project manager'), ('estimator', 'Estimator'), ('purchasing', 'Purchasing'),
                   ('detailer', 'Detailer'), ('sales', 'Sales'), ('supplier', 'Raw materials (supplier)')) AS r(key, label);

INSERT INTO role_permissions (tenant_id, role_key, permission, allowed)
SELECT t.id, rp.role_key, rp.permission, true
FROM tenants t
CROSS JOIN (VALUES
  ('admin', 'projects.manage'), ('admin', 'takeoff_estimate'), ('admin', 'quotations.send'), ('admin', 'bids_pos'),
  ('admin', 'detailing_receiving'), ('admin', 'prices.view'), ('admin', 'team.manage'),
  ('pm', 'projects.manage'), ('pm', 'takeoff_estimate'), ('pm', 'quotations.send'), ('pm', 'prices.view'),
  ('estimator', 'takeoff_estimate'), ('estimator', 'prices.view'),
  ('purchasing', 'bids_pos'), ('purchasing', 'prices.view'),
  ('detailer', 'detailing_receiving'),
  ('sales', 'quotations.send')) AS rp(role_key, permission);

INSERT INTO users (id, tenant_id, email, name, status) VALUES
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'admin@usstair.test', 'Alex Admin', 'active'),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-000000000003', 'owner@newco.test', 'Nora New', 'active'),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-000000000001', 'pm@usstair.test', 'Priya PM', 'active'),
  ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-000000000001', 'evan@usstair.test', 'Evan Estimator', 'active'),
  ('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-a000-000000000001', 'erin@usstair.test', 'Erin Estimator', 'active'),
  ('00000000-0000-4000-b000-000000000006', '00000000-0000-4000-a000-000000000001', 'paul@usstair.test', 'Paul Purchasing', 'active'),
  ('00000000-0000-4000-b000-000000000007', '00000000-0000-4000-a000-000000000002', 'admin@second.test', 'Olga Other', 'active'),
  ('00000000-0000-4000-b000-000000000008', '00000000-0000-4000-a000-000000000001', 'gone@usstair.test', 'Dana Departed', 'deactivated'),
  ('00000000-0000-4000-b000-000000000009', '00000000-0000-4000-a000-000000000002', 'est@second.test', 'Sam Second', 'active');

INSERT INTO user_roles (tenant_id, user_id, role_key) VALUES
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', 'admin'),
  ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-b000-000000000002', 'admin'),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000003', 'pm'),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000003', 'estimator'),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000004', 'estimator'),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000005', 'estimator'),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000006', 'purchasing'),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-b000-000000000007', 'admin'),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000008', 'estimator'),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-b000-000000000009', 'estimator');

INSERT INTO customer_companies (id, tenant_id, name, email_domain, persona) VALUES
  ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-a000-000000000001', 'BuildCo General Contractors', 'buildco.test', 'gc'),
  ('00000000-0000-4000-d000-000000000002', '00000000-0000-4000-a000-000000000001', 'Steelworks Erectors', 'steelworks.test', 'erector'),
  ('00000000-0000-4000-d000-000000000003', '00000000-0000-4000-a000-000000000001', 'Harbor Architects', 'harbor.test', 'architect'),
  ('00000000-0000-4000-d000-000000000009', '00000000-0000-4000-a000-000000000002', 'Other Tenant Customer', 'othercust.test', 'gc');

INSERT INTO projects (id, tenant_id, number, name, customer_company_id, contact_name, contact_email, job_site, due_at, trade, stage, estimator_id, received_at, quoted_value, value_is_estimate, open_items, next_step, source, updated_at) VALUES
  ('00000000-0000-4000-e000-000000000001', '00000000-0000-4000-a000-000000000001', 'B-2611', 'Riverside Medical Center — Stair 3', '00000000-0000-4000-d000-000000000001', 'Jordan Lee', 'jordan@buildco.test', 'Phoenix, AZ', now() + interval '3 days', 'stairs', 'new', NULL, now() - interval '1 day', NULL, false, 0, 'Assign an estimator', 'portal', now()),
  ('00000000-0000-4000-e000-000000000002', '00000000-0000-4000-a000-000000000001', 'B-2612', 'Mesa Library Railings', '00000000-0000-4000-d000-000000000003', 'Ana Ruiz', 'ana@harbor.test', 'Mesa, AZ', now() + interval '10 days', 'railings', 'new', NULL, now() - interval '2 hours', 180000, true, 0, 'Assign an estimator', 'email', now()),
  ('00000000-0000-4000-e000-000000000003', '00000000-0000-4000-a000-000000000001', 'B-2605', 'Tempe Parking Garage Stairs', '00000000-0000-4000-d000-000000000002', 'Chris Park', 'chris@steelworks.test', 'Tempe, AZ', now() + interval '5 days', 'stairs', 'takeoff', '00000000-0000-4000-b000-000000000004', now() - interval '6 days', NULL, false, 2, 'Finish takeoff', 'staff', now()),
  ('00000000-0000-4000-e000-000000000004', '00000000-0000-4000-a000-000000000001', 'B-2598', 'Scottsdale Office Ladders', '00000000-0000-4000-d000-000000000001', 'Jordan Lee', 'jordan@buildco.test', 'Scottsdale, AZ', now() + interval '14 days', 'ladders', 'estimate', '00000000-0000-4000-b000-000000000005', now() - interval '9 days', 42000, true, 1, 'Price misc metals', 'portal', now()),
  ('00000000-0000-4000-e000-000000000005', '00000000-0000-4000-a000-000000000001', 'B-2590', 'Chandler High School Stairs', '00000000-0000-4000-d000-000000000001', 'Jordan Lee', 'jordan@buildco.test', 'Chandler, AZ', now() - interval '2 days', 'stairs', 'quotation_sent', '00000000-0000-4000-b000-000000000004', now() - interval '20 days', 265000, false, 0, 'Waiting on customer', 'portal', now()),
  ('00000000-0000-4000-e000-000000000006', '00000000-0000-4000-a000-000000000001', 'B-2575', 'Gilbert Warehouse Mezzanine', '00000000-0000-4000-d000-000000000002', 'Chris Park', 'chris@steelworks.test', 'Gilbert, AZ', now() - interval '12 days', 'misc_metals', 'awarded', '00000000-0000-4000-b000-000000000003', now() - interval '40 days', 98000, false, 0, 'Hand off to PM', 'staff', now() - interval '5 days'),
  ('00000000-0000-4000-e000-000000000007', '00000000-0000-4000-a000-000000000001', 'B-2581', 'Glendale Clinic Windows', '00000000-0000-4000-d000-000000000003', 'Ana Ruiz', 'ana@harbor.test', 'Glendale, AZ', now() + interval '2 days', 'windows', 'revision_requested', '00000000-0000-4000-b000-000000000005', now() - interval '15 days', 61000, false, 3, 'Revise quotation', 'email', now()),
  ('00000000-0000-4000-e000-000000000009', '00000000-0000-4000-a000-000000000002', 'B-0001', 'Other Tenant Secret Project', '00000000-0000-4000-d000-000000000009', 'X', 'x@othercust.test', 'Elsewhere', now() + interval '4 days', 'stairs', 'new', NULL, now(), NULL, false, 0, NULL, 'staff', now());
