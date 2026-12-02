-- Demo data on top of seed.sql, for local development and the end-to-end run.
-- Loaded by `npm run db:seed` (not by the test fixture). Idempotent.
--
-- Adds to U.S. Stair Corporation: Chris K. (pm), Luis T. (detailer), the customer
-- company Apex Structural with one portal user, and 13 more projects (20 in total)
-- across every stage. Adds 2 projects to Test Fab Co (3 in total).

INSERT INTO users (id, tenant_id, email, name, status, sign_in_method, last_sign_in_at) VALUES
  ('00000000-0000-4000-b000-000000000010', '00000000-0000-4000-a000-000000000001', 'chris.k@usstair.test', 'Chris K.', 'active', 'email_link', now() - interval '20 minutes'),
  ('00000000-0000-4000-b000-000000000011', '00000000-0000-4000-a000-000000000001', 'luis.t@usstair.test', 'Luis T.', 'active', 'email_link', now() - interval '2 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO user_roles (tenant_id, user_id, role_key) VALUES
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000010', 'pm'),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000011', 'detailer')
ON CONFLICT (user_id, role_key) DO NOTHING;

INSERT INTO customer_companies (id, tenant_id, name, email_domain, persona) VALUES
  ('00000000-0000-4000-d000-000000000004', '00000000-0000-4000-a000-000000000001', 'Apex Structural', 'apexstructural.test', 'general_contractor'),
  ('00000000-0000-4000-d000-000000000010', '00000000-0000-4000-a000-000000000002', 'Valley Builders', 'valleybuilders.test', 'general_contractor')
ON CONFLICT (id) DO NOTHING;

INSERT INTO customer_users (id, tenant_id, customer_company_id, email, name, persona, status) VALUES
  ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-d000-000000000004',
   'dana@apexstructural.test', 'Dana R.', 'general_contractor', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO projects (id, tenant_id, number, name, customer_company_id, contact_name, contact_email, job_site, due_at, trade, price_scope, stage, estimator_id, received_at, quoted_value, value_is_estimate, open_items, next_step, source, updated_at) VALUES
  ('00000000-0000-4000-e000-000000000010', '00000000-0000-4000-a000-000000000001', 'B-2621', 'Sonoran Ridge Apartments', '00000000-0000-4000-d000-000000000004', 'Dana R.', 'dana@apexstructural.test', 'Tucson, AZ', now() + interval '9 days', 'stairs', '{stairs,guards_handrails}', 'new', NULL, now() - interval '3 hours', NULL, false, 0, 'Assign an estimator', 'email', now()),
  ('00000000-0000-4000-e000-000000000011', '00000000-0000-4000-a000-000000000001', 'B-2619', 'Ridgeline Medical Office', '00000000-0000-4000-d000-000000000004', 'Dana R.', 'dana@apexstructural.test', 'Phoenix, AZ', now() + interval '2 days', 'stairs', '{stairs,guards_handrails}', 'takeoff', '00000000-0000-4000-b000-000000000003', now() - interval '4 days', NULL, false, 1, 'Confirm stair count', 'portal', now()),
  ('00000000-0000-4000-e000-000000000012', '00000000-0000-4000-a000-000000000001', 'B-2618', 'Sun Valley Clinic', '00000000-0000-4000-d000-000000000004', 'Dana R.', 'dana@apexstructural.test', 'Peoria, AZ', now() + interval '6 days', 'stairs', '{stairs}', 'estimate', '00000000-0000-4000-b000-000000000010', now() - interval '8 days', 74500, true, 0, 'Finish estimate', 'portal', now()),
  ('00000000-0000-4000-e000-000000000013', '00000000-0000-4000-a000-000000000001', 'B-2616', 'Camelback Tower Rails', '00000000-0000-4000-d000-000000000003', 'Ana Ruiz', 'ana@harbor.test', 'Phoenix, AZ', now() + interval '12 days', 'railings', '{guards_handrails}', 'new', NULL, now() - interval '1 day', NULL, false, 0, 'Assign an estimator', 'portal', now()),
  ('00000000-0000-4000-e000-000000000014', '00000000-0000-4000-a000-000000000001', 'B-2614', 'Papago Logistics Ladders', '00000000-0000-4000-d000-000000000002', 'Chris Park', 'chris@steelworks.test', 'Tempe, AZ', now() + interval '20 days', 'ladders', '{ladders}', 'takeoff', '00000000-0000-4000-b000-000000000005', now() - interval '5 days', NULL, false, 0, 'Takeoff', 'staff', now()),
  ('00000000-0000-4000-e000-000000000015', '00000000-0000-4000-a000-000000000001', 'B-2609', 'Desert Sky Middle School', '00000000-0000-4000-d000-000000000001', 'Jordan Lee', 'jordan@buildco.test', 'Glendale, AZ', now() - interval '1 day', 'stairs', '{stairs,guards_handrails}', 'quotation_sent', '00000000-0000-4000-b000-000000000005', now() - interval '18 days', 212000, false, 0, 'Waiting on customer', 'portal', now()),
  ('00000000-0000-4000-e000-000000000016', '00000000-0000-4000-a000-000000000001', 'B-2602', 'Arcadia Lofts Balconies', '00000000-0000-4000-d000-000000000004', 'Dana R.', 'dana@apexstructural.test', 'Phoenix, AZ', now() + interval '4 days', 'railings', '{guards_handrails}', 'revision_requested', '00000000-0000-4000-b000-000000000010', now() - interval '16 days', 88000, false, 2, 'Revise quotation', 'portal', now()),
  ('00000000-0000-4000-e000-000000000017', '00000000-0000-4000-a000-000000000001', 'B-2595', 'Mesa Fire Station 9', '00000000-0000-4000-d000-000000000001', 'Jordan Lee', 'jordan@buildco.test', 'Mesa, AZ', now() - interval '20 days', 'stairs', '{stairs}', 'awarded', '00000000-0000-4000-b000-000000000004', now() - interval '45 days', 143500, false, 0, 'Open job', 'staff', now() - interval '10 days'),
  ('00000000-0000-4000-e000-000000000018', '00000000-0000-4000-a000-000000000001', 'B-2588', 'Chandler Data Center Platforms', '00000000-0000-4000-d000-000000000002', 'Chris Park', 'chris@steelworks.test', 'Chandler, AZ', now() - interval '25 days', 'misc_metals', '{misc_metals}', 'lost', '00000000-0000-4000-b000-000000000005', now() - interval '50 days', 310000, false, 0, NULL, 'email', now() - interval '20 days'),
  ('00000000-0000-4000-e000-000000000019', '00000000-0000-4000-a000-000000000001', 'B-2584', 'Tempe Town Lake Pedestrian Bridge', '00000000-0000-4000-d000-000000000003', 'Ana Ruiz', 'ana@harbor.test', 'Tempe, AZ', now() - interval '30 days', 'railings', '{guards_handrails}', 'lost', '00000000-0000-4000-b000-000000000003', now() - interval '60 days', 97000, false, 0, NULL, 'email', now() - interval '28 days'),
  ('00000000-0000-4000-e000-000000000020', '00000000-0000-4000-a000-000000000001', 'B-2622', 'Goodyear Distribution Center', '00000000-0000-4000-d000-000000000004', 'Dana R.', 'dana@apexstructural.test', 'Goodyear, AZ', now() + interval '15 days', 'stairs', '{stairs,ladders}', 'new', NULL, now() - interval '30 minutes', NULL, false, 0, 'Assign an estimator', 'portal', now()),
  ('00000000-0000-4000-e000-000000000021', '00000000-0000-4000-a000-000000000001', 'B-2617', 'Scottsdale Quarter Garage', '00000000-0000-4000-d000-000000000001', 'Jordan Lee', 'jordan@buildco.test', 'Scottsdale, AZ', now() + interval '7 days', 'stairs', '{stairs,guards_handrails}', 'estimate', '00000000-0000-4000-b000-000000000004', now() - interval '7 days', 156000, true, 1, 'Price handrails', 'staff', now()),
  ('00000000-0000-4000-e000-000000000022', '00000000-0000-4000-a000-000000000001', 'B-2577', 'Phoenix Sky Harbor Mezzanine', '00000000-0000-4000-d000-000000000002', 'Chris Park', 'chris@steelworks.test', 'Phoenix, AZ', now() - interval '35 days', 'misc_metals', '{misc_metals}', 'awarded', '00000000-0000-4000-b000-000000000010', now() - interval '70 days', 186400, false, 0, 'Open job', 'portal', now() - interval '30 days'),
  ('00000000-0000-4000-e000-000000000023', '00000000-0000-4000-a000-000000000002', 'B-0002', 'Valley Builders Shop Stair', '00000000-0000-4000-d000-000000000010', 'Val B.', 'val@valleybuilders.test', 'Mesa, AZ', now() + interval '6 days', 'stairs', '{stairs}', 'takeoff', '00000000-0000-4000-b000-000000000009', now() - interval '2 days', NULL, false, 0, 'Takeoff', 'staff', now()),
  ('00000000-0000-4000-e000-000000000024', '00000000-0000-4000-a000-000000000002', 'B-0003', 'Valley Builders Rail Package', '00000000-0000-4000-d000-000000000010', 'Val B.', 'val@valleybuilders.test', 'Mesa, AZ', now() + interval '11 days', 'railings', '{guards_handrails}', 'new', NULL, now() - interval '1 day', NULL, false, 0, 'Assign an estimator', 'email', now())
ON CONFLICT (id) DO NOTHING;
