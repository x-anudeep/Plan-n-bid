import { StageTabs } from '../../app/ui';

/** Team | Company page. */
export function TeamTabs() {
  return (
    <StageTabs
      label="Team pages"
      tabs={[
        { to: '/vendor/team', label: 'People' },
        { to: '/vendor/company', label: 'Company page' },
      ]}
    />
  );
}
