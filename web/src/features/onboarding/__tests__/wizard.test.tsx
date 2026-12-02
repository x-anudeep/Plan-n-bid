import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { configureApiClient } from '../../../app/api/client';
import { setDevUserId } from '../../../app/mock/devUser';
import { setMockLatency } from '../../../app/mock/mockServer';
import { SEED_USERS, type SeedStaff } from '../../../app/mock/seed';
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import '../../projects/mock';
import { resetOnboardingMock } from '../mock';

const nora = SEED_USERS.find((u) => u.name === 'Nora New') as SeedStaff;

function renderAt(path: string, userId: string) {
  setDevUserId(userId);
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
  resetOnboardingMock();
  nora.onboardingRequired = true;
});

describe('onboarding wizard', () => {
  it('an admin who must onboard lands on /onboarding and starts at Company', async () => {
    const router = renderAt('/', nora.id);
    expect(await screen.findByRole('heading', { name: 'Set up your company' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/onboarding');
    expect(screen.getByRole('button', { name: /Company/, current: 'step' })).toBeInTheDocument();
  });

  it('shows validation from the API and stays on the step', async () => {
    const user = userEvent.setup();
    renderAt('/onboarding', nora.id);
    await screen.findByRole('heading', { name: 'Set up your company' });
    await user.type(screen.getByRole('textbox', { name: 'Company name' }), 'NewCo');
    await user.type(screen.getByRole('textbox', { name: 'Email domain' }), 'nope');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Enter a domain like usstair.com.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Company/, current: 'step' })).toBeInTheDocument();
  });

  it('README §8 flow: answer, review in plain words, apply → /home', async () => {
    const user = userEvent.setup();
    const router = renderAt('/onboarding', nora.id);
    await screen.findByRole('heading', { name: 'Set up your company' });
    const next = () => user.click(screen.getByRole('button', { name: /^(Next|Review setup)$/ }));

    // Company
    await user.type(screen.getByRole('textbox', { name: 'Company name' }), 'NewCo Metals');
    await user.type(screen.getByRole('textbox', { name: 'Email domain' }), 'newco.test');
    // What the company does, and who manufactures
    await user.click(screen.getByRole('radio', { name: 'Fabricate and install' }));
    await next();
    // Portals: staff app always on; keep the customer portal
    expect(await screen.findByRole('checkbox', { name: /Customer portal/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Supplier portal/ })).toBeDisabled();
    await next();
    // Sign-in (default Microsoft)
    await screen.findByRole('radiogroup', { name: 'Sign-in provider' });
    await next();
    // Trades
    await user.click(await screen.findByRole('button', { name: 'Stairs' }));
    await user.click(screen.getByRole('button', { name: 'Railings' }));
    await next();
    // Team: 2 estimators, 1 PM
    const est = await screen.findByRole('spinbutton', { name: 'Estimating' });
    await user.clear(est);
    await user.type(est, '2');
    const pm = screen.getByRole('spinbutton', { name: 'Project management' });
    await user.clear(pm);
    await user.type(pm, '1');
    await next();
    // People: Pat is PM and estimator
    await user.click(await screen.findByRole('button', { name: '+ Add a person' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Pat Both');
    await user.type(screen.getByRole('textbox', { name: 'Work email' }), 'pat@newco.test');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Main job' }), 'project_management');
    await user.click(screen.getByRole('button', { name: '+ Someone does more than one job' }));
    await user.type(screen.getByRole('combobox', { name: 'Who' }), 'Pat Both');
    const jobs = screen.getByRole('group', { name: 'Jobs for Pat Both' });
    await user.click(within(jobs).getByRole('button', { name: 'Project manager' }));
    await user.click(within(jobs).getByRole('button', { name: 'Estimator' }));
    await next();
    // Approvals, Customers, Policies, Custom fields
    await screen.findByRole('radiogroup', { name: 'Quotation approver' });
    await next();
    await user.click(await screen.findByRole('button', { name: 'General contractors' }));
    await next();
    await screen.findByRole('spinbutton', { name: 'Quotations are valid for (days)' });
    await next();
    await screen.findByRole('button', { name: '+ Add a field' });
    await next();

    // Review
    expect(await screen.findByRole('heading', { name: "You'll have 2 logins besides yours" })).toBeInTheDocument();
    expect(screen.getByText('Pat Both')).toBeInTheDocument();
    expect(screen.getByText('Project manager + Estimator · pat@newco.test')).toBeInTheDocument();
    expect(screen.getByText('1 invite will be emailed when you apply.')).toBeInTheDocument();
    expect(screen.getAllByText(/can see all projects and assign them/)).toHaveLength(2); // Admin and Project manager

    await user.click(screen.getByRole('button', { name: 'Apply and send invites' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
  });

  it('resumes where you left off', async () => {
    const user = userEvent.setup();
    renderAt('/onboarding', nora.id);
    await screen.findByRole('heading', { name: 'Set up your company' });
    await user.type(screen.getByRole('textbox', { name: 'Company name' }), 'NewCo');
    await user.type(screen.getByRole('textbox', { name: 'Email domain' }), 'newco.test');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('group', { name: 'Portals' });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('radiogroup', { name: 'Sign-in provider' });

    // Come back later: starts at Sign-in, the first unanswered question.
    document.body.innerHTML = '';
    renderAt('/onboarding', nora.id);
    expect(await screen.findByRole('radiogroup', { name: 'Sign-in provider' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign-in/, current: 'step' })).toBeInTheDocument();
  });

  it('people without team.manage cannot open onboarding', async () => {
    const evan = SEED_USERS.find((u) => u.name === 'Evan Estimator')!;
    const router = renderAt('/onboarding', evan.id);
    await waitFor(() => expect(router.state.location.pathname).toBe('/my-projects'));
  });
});
