import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { configureApiClient } from '../../../app/api/client';
import { setDevUserId } from '../../../app/mock/devUser';
import { sampleData, setMockLatency } from '../../../app/mock/mockServer';
import { SEED_USERS } from '../../../app/mock/seed';
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { resetProjectsMock } from '../mock';

const byName = (n: string) => SEED_USERS.find((u) => u.name === n)!;

function renderAs(userName: string, path: string) {
  setDevUserId(byName(userName).id);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}

beforeEach(() => {
  configureApiClient({ mock: true, onUnauthorized: vi.fn() });
  setMockLatency(0);
  // Fixture rows, not handoff sample data (its ids don't match the seeded users).
  delete sampleData.staff.projects;
  resetProjectsMock();
});

describe('Home', () => {
  it('shows counts and the assign list; Assign… then Undo', async () => {
    const user = userEvent.setup();
    renderAs('Alex Admin', '/home');
    expect(await screen.findByRole('heading', { name: /Alex/ })).toBeInTheDocument();
    const list = await screen.findByRole('heading', { name: /Assign new projects/ });
    const section = list.closest('section')!;
    await within(section).findByText(/Riverside Medical Center/);

    const select = within(section).getByRole('combobox', { name: 'Assign B-2611…' });
    expect(within(select).getByRole('option', { name: 'Evan Estimator · 2 open' })).toBeInTheDocument();
    await user.selectOptions(select, '00000000-0000-4000-b000-000000000004');

    expect(await screen.findByText('B-2611 assigned to Evan Estimator.')).toBeInTheDocument();
    await waitFor(() => expect(within(section).queryByText(/Riverside Medical Center/)).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await within(section).findByText(/Riverside Medical Center/)).toBeInTheDocument();
  });

  it('an estimator sees no assign list', async () => {
    renderAs('Evan Estimator', '/home');
    await screen.findByRole('heading', { name: /Evan/ });
    expect(screen.queryByRole('heading', { name: /Assign new projects/ })).toBeNull();
    expect(screen.queryByRole('link', { name: '+ New project' })).toBeNull();
  });
});

describe('All projects', () => {
  it('search goes into the URL (debounced) and filters the table; no Open job button', async () => {
    const user = userEvent.setup();
    const router = renderAs('Alex Admin', '/projects');
    await screen.findByText('Mesa Library Railings');
    expect(screen.queryByRole('button', { name: /open job/i })).toBeNull();

    await user.type(screen.getByRole('searchbox', { name: 'Search projects' }), 'mesa');
    await waitFor(() => expect(router.state.location.search).toBe('?q=mesa'), { timeout: 2000 });
    await waitFor(() => expect(screen.queryByText('Chandler High School Stairs')).toBeNull());
    expect(screen.getByText('Mesa Library Railings')).toBeInTheDocument();
  });

  it('reads filters from the URL', async () => {
    renderAs('Alex Admin', '/projects?stage=awarded');
    expect(await screen.findByText('Gilbert Warehouse Mezzanine')).toBeInTheDocument();
    expect(screen.queryByText('Mesa Library Railings')).toBeNull();
    expect(screen.getByRole('button', { name: /Awarded/, pressed: true })).toBeInTheDocument();
  });

  it('managers get Assign… dropdowns; estimators see names only and only their projects', async () => {
    renderAs('Alex Admin', '/projects');
    expect(await screen.findByRole('combobox', { name: 'Assign B-2611…' })).toBeInTheDocument();
  });

  it('an estimator sees only their own projects, without Assign…', async () => {
    renderAs('Evan Estimator', '/projects');
    expect(await screen.findByText('Tempe Parking Garage Stairs')).toBeInTheDocument();
    expect(screen.queryByText('Mesa Library Railings')).toBeNull();
    expect(screen.queryByRole('combobox', { name: /Assign B-/ })).toBeNull();
  });
});

describe('My projects', () => {
  it('lists only my projects with counts by step', async () => {
    renderAs('Erin Estimator', '/my-projects');
    expect(await screen.findByText('Scottsdale Office Ladders')).toBeInTheDocument();
    expect(screen.getByText('Glendale Clinic Windows')).toBeInTheDocument();
    expect(screen.queryByText('Tempe Parking Garage Stairs')).toBeNull();
    const open = screen.getByText('Open').closest('.kpi')!;
    expect(within(open as HTMLElement).getByText('2')).toBeInTheDocument();
  });
});

describe('New project', () => {
  it('creates a project and shows the summary', async () => {
    const user = userEvent.setup();
    renderAs('Alex Admin', '/projects/new');
    await screen.findByRole('heading', { name: 'New project' });
    expect(screen.getByRole('textbox', { name: 'Paste an email (coming later)' })).toBeDisabled();

    await user.click(await screen.findByRole('button', { name: /BuildCo General Contractors/ }));
    await user.type(screen.getByRole('textbox', { name: 'Contact email' }), 'jordan@buildco.test');
    await user.type(screen.getByRole('textbox', { name: 'Project name *' }), 'Airport Stair 9');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Leave unassigned' }), '00000000-0000-4000-b000-000000000005');
    await user.click(screen.getByRole('button', { name: 'Create project' }));

    expect(await screen.findByRole('heading', { name: 'Created B-2613' })).toBeInTheDocument();
    const summary = screen.getByLabelText('Created summary');
    expect(within(summary).getByText('Erin Estimator')).toBeInTheDocument();
    expect(within(summary).getByText('Yes, emailed jordan@buildco.test')).toBeInTheDocument();
  });

  it('offers trades, price scope and custom fields from onboarding, and sends custom_fields', async () => {
    const user = userEvent.setup();
    const { projectsApi } = await import('../api');
    const create = vi.spyOn(projectsApi, 'create');
    renderAs('Alex Admin', '/projects/new');
    const wage = await screen.findByRole('combobox', { name: 'Wage type' });
    await user.type(screen.getByRole('textbox', { name: 'Project name *' }), 'Union Hall Rail');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Trade' }), 'railings');
    await user.click(screen.getByRole('button', { name: 'Galvanizing' }));
    await user.selectOptions(wage, 'Prevailing');
    await user.click(screen.getByRole('button', { name: 'Create project' }));
    await screen.findByRole('heading', { name: /^Created B-/ });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ trade: 'railings', price_scope: ['Galvanizing'], custom_fields: { wage_type: 'Prevailing' } }),
    );
    create.mockRestore();
  });

  it('requires a name', async () => {
    const user = userEvent.setup();
    renderAs('Alex Admin', '/projects/new');
    await user.click(await screen.findByRole('button', { name: 'Create project' }));
    expect(await screen.findByText('Project name is required.')).toBeInTheDocument();
  });
});
