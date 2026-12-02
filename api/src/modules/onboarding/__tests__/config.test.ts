import { describe, expect, it } from 'vitest';
import { PERMISSIONS, buildTenantConfig } from '../config.js';
import type { Answers } from '../questions.v1.js';

const team = (t: Partial<Record<'estimating' | 'project_management' | 'purchasing' | 'detailing' | 'sales', number>>) => ({
  estimating: 0,
  project_management: 0,
  purchasing: 0,
  detailing: 0,
  sales: 0,
  ...t,
});
const enabled = (a: Answers) => buildTenantConfig(a).roles.filter((r) => r.enabled).map((r) => r.key);

describe('buildTenantConfig', () => {
  it('business and portals: customer portal on by default, supplier portal always reserved', () => {
    expect(buildTenantConfig({}).settings.portals).toEqual({ staff: true, customer: true, supplier: false });
    const c = buildTenantConfig({
      business: { kind: 'fabricate_install', manufacturing: 'in_house', manufacturer_name: 'ignored' },
      portals: { customer: false, supplier: false },
    });
    expect(c.settings).toMatchObject({
      business_kind: 'fabricate_install',
      manufacturing: 'in_house',
      manufacturer_name: null,
      portals: { staff: true, customer: false, supplier: false },
    });
  });

  it('2 estimators + 1 PM → 3 seats', () => {
    const c = buildTenantConfig({ team_size: team({ estimating: 2, project_management: 1 }) });
    expect(c.seats).toEqual([
      { name: null, email: null, role_keys: ['estimator'] },
      { name: null, email: null, role_keys: ['estimator'] },
      { name: null, email: null, role_keys: ['pm'] },
    ]);
  });

  it('one person who is PM + estimator → one seat with two roles', () => {
    const c = buildTenantConfig({
      team_size: team({ estimating: 1, project_management: 1 }),
      people: { people: [{ name: 'Pat Lee', email: 'pat@usstair.com', job: 'project_management' }] },
      multi_role: { people: [{ name: 'pat lee', roles: ['pm', 'estimator'] }] },
    });
    expect(c.seats).toEqual([{ name: 'Pat Lee', email: 'pat@usstair.com', role_keys: ['pm', 'estimator'] }]);
  });

  it('README §8: 2 estimators, 1 PM, one of them both → 2 seats', () => {
    const c = buildTenantConfig({
      team_size: team({ estimating: 2, project_management: 1 }),
      multi_role: { people: [{ name: 'Pat', roles: ['pm', 'estimator'] }] },
    });
    expect(c.seats).toEqual([
      { name: 'Pat', email: null, role_keys: ['pm', 'estimator'] },
      { name: null, email: null, role_keys: ['estimator'] },
    ]);
  });

  it('named people fill the head count before unnamed seats are added', () => {
    const c = buildTenantConfig({
      team_size: team({ estimating: 3 }),
      people: {
        people: [
          { name: 'Evan', email: 'evan@x.com', job: 'estimating' },
          { name: 'Erin', email: null, job: 'estimating' },
        ],
      },
    });
    expect(c.seats.map((s) => s.name)).toEqual(['Evan', 'Erin', null]);
  });

  it('outside detailing → no detailer role and no detailer seats', () => {
    const a: Answers = { team_size: team({ detailing: 2, estimating: 1 }), detailing: { mode: 'outside' } };
    expect(enabled(a)).not.toContain('detailer');
    expect(buildTenantConfig(a).seats.some((s) => s.role_keys.includes('detailer'))).toBe(false);
    expect(enabled({ detailing: { mode: 'in_house' }, team_size: team({}) })).toContain('detailer');
  });

  it('jobs nobody does are disabled; admin always on; supplier reserved and off', () => {
    const roles = enabled({ team_size: team({ estimating: 1 }) });
    expect(roles).toEqual(['admin', 'estimator']);
    expect(buildTenantConfig({}).roles.find((r) => r.key === 'supplier')).toMatchObject({ enabled: false, is_system: true });
  });

  it('PO limit and approver land in settings', () => {
    const c = buildTenantConfig({ po_approval: { role: 'pm', limit: 25000 } });
    expect(c.settings).toMatchObject({ po_approval_limit: 25000, po_approver_role: 'pm' });
  });

  it('quote approver: quotations.send only on that role and admin', () => {
    const c = buildTenantConfig({ quote_approver: { role: 'pm' } });
    const holders = Object.entries(c.permissions)
      .filter(([, ps]) => ps.includes('quotations.send'))
      .map(([r]) => r)
      .sort();
    expect(holders).toEqual(['admin', 'pm']);
    const adminOnly = buildTenantConfig({ quote_approver: { role: 'admin' } });
    expect(Object.entries(adminOnly.permissions).filter(([, ps]) => ps.includes('quotations.send')).map(([r]) => r)).toEqual(['admin']);
  });

  it('admin always keeps every permission', () => {
    for (const a of [{}, { quote_approver: { role: 'sales' as const } }, { team_size: team({}) }, { detailing: { mode: 'outside' as const } }]) {
      expect(buildTenantConfig(a).permissions.admin).toEqual([...PERMISSIONS]);
    }
  });

  it('defaults follow README §5.2 when nothing is answered', () => {
    const c = buildTenantConfig({});
    expect(c.permissions.estimator).toEqual(['takeoff_estimate', 'prices.view']);
    expect(c.permissions.pm).toEqual(['projects.manage', 'takeoff_estimate', 'quotations.send', 'prices.view']);
    expect(c.settings).toMatchObject({ quotation_validity_days: 30, upload_limit_mb: 50 });
    expect(c.seats).toEqual([]);
  });

  it('trades, sign-in, policies, restricted, customers, custom fields', () => {
    const c = buildTenantConfig({
      company: { name: 'U.S. Stair', email_domain: 'usstair.com' },
      sign_in: { provider: 'microsoft', email_link: false },
      trades: { keys: ['stairs', 'railings'], other: ['Canopies'] },
      policies: { quotation_validity_days: 45, upload_limit_mb: 200 },
      restricted: { takes_restricted: true, allowed_roles: ['pm'] },
      customer_types: { types: ['gc', 'erector'] },
      custom_fields: {
        fields: [
          { label: 'Bonding required', type: 'bool', required: true },
          { label: 'Bonding required', type: 'text', required: false },
          { label: 'Wage type', type: 'select', options: ['Prevailing', 'Open shop'], required: false },
        ],
      },
    });
    expect(c.tenant).toEqual({ name: 'U.S. Stair', email_domain: 'usstair.com', sso_provider: 'microsoft', email_link_enabled: false });
    expect(c.trades.filter((t) => t.enabled).map((t) => t.key)).toEqual(['stairs', 'railings', 'other_canopies']);
    expect(Object.keys(c.settings.price_scope_options as object)).toEqual(['stairs', 'railings', 'other_canopies']);
    expect(c.settings).toMatchObject({
      quotation_validity_days: 45,
      upload_limit_mb: 200,
      restricted_projects: { enabled: true, allowed_roles: ['admin', 'pm'] },
      customer_personas: ['gc', 'erector'],
    });
    expect(c.custom_fields.map((f) => f.key)).toEqual(['bonding_required', 'bonding_required_2', 'wage_type']);
    expect(c.custom_fields[2]!.options).toEqual(['Prevailing', 'Open shop']);
  });

  it('no SSO → email links stay on', () => {
    expect(buildTenantConfig({ sign_in: { provider: 'none', email_link: false } }).tenant.email_link_enabled).toBe(true);
  });

  it('same answers → same output', () => {
    const a: Answers = {
      team_size: team({ estimating: 2, project_management: 1, sales: 1 }),
      people: { people: [{ name: 'A', email: 'a@x.com', job: 'sales' }] },
      quote_approver: { role: 'sales' },
      trades: { keys: ['ladders'], other: [] },
    };
    expect(buildTenantConfig(a)).toEqual(buildTenantConfig(structuredClone(a)));
    expect(JSON.stringify(buildTenantConfig(a))).toBe(JSON.stringify(buildTenantConfig(a)));
  });
});
