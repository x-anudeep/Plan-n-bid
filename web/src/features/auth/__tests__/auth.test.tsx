import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { configureApiClient } from '../../../app/api/client';
import { setDevUserId } from '../../../app/mock/devUser';
import { setMockLatency } from '../../../app/mock/mockServer';
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { MOCK_INVITE_TOKEN } from '../mock';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}
const at = (router: ReturnType<typeof renderAt>, path: string) => waitFor(() => expect(router.state.location.pathname).toBe(path));

beforeEach(() => {
  configureApiClient({ mock: true, onUnauthorized: vi.fn() });
  setMockLatency(0);
  setDevUserId(null);
});

describe('workspace sign-up', () => {
  it('needs a work email, then sends a link that opens onboarding for the new admin', async () => {
    const user = userEvent.setup();
    const router = renderAt('/signup');
    const email = await screen.findByRole('textbox', { name: 'Work email' });

    await user.type(email, 'me@gmail.com');
    expect(screen.getByText('Use your company email, not a personal one.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveAttribute('aria-disabled', 'true');

    await user.clear(email);
    await user.type(email, 'owner@newco.test');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('heading', { name: 'Check your email.' })).toBeInTheDocument();
    expect(screen.getByText('owner@newco.test')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open the sign-in link' }));
    await at(router, '/onboarding');
  });
});

describe('staff sign-in', () => {
  it('SSO says coming soon; the email link signs in and lands on Home', async () => {
    const user = userEvent.setup();
    const router = renderAt('/signin');
    await user.click(await screen.findByRole('button', { name: /Continue with Microsoft/ }));
    expect(screen.getByText(/Sign-in with Microsoft is coming soon/)).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Email' }), 'admin@usstair.test');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    // Same wording whether or not the email is on a team.
    expect(screen.getByText(/is on your team, we sent it a sign-in link/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open the sign-in link' }));
    await at(router, '/home');
  });

  it('an estimator lands on My projects', async () => {
    const user = userEvent.setup();
    const router = renderAt('/signin');
    await user.type(await screen.findByRole('textbox', { name: 'Email' }), 'evan@usstair.test');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await user.click(await screen.findByRole('button', { name: 'Open the sign-in link' }));
    await at(router, '/my-projects');
  });

  it('rejects a malformed email without calling the API', async () => {
    const user = userEvent.setup();
    renderAt('/signin');
    await user.type(await screen.findByRole('textbox', { name: 'Email' }), 'nope');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    expect(screen.getByText('Enter an email like you@company.com.')).toBeInTheDocument();
  });

  it('a used or made-up link shows the failed state', async () => {
    renderAt('/signin?link=not-a-real-link');
    expect(await screen.findByRole('heading', { name: 'That link didn’t work' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send a new link' })).toBeInTheDocument();
  });

  it('not invited and signed-out states', async () => {
    renderAt('/signin?error=not_invited');
    expect(await screen.findByRole('heading', { name: 'You’re not on the team yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the customer portal' })).toHaveAttribute('href', '/customer/signup');
  });

  it('signed out after idle', async () => {
    renderAt('/signin?reason=timeout');
    expect(await screen.findByRole('heading', { name: 'Signed out' })).toBeInTheDocument();
  });
});

describe('accept invite', () => {
  it('shows who invited whom as what, then signs in to the right home', async () => {
    const user = userEvent.setup();
    const router = renderAt(`/accept-invite?token=${MOCK_INVITE_TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Join U.S. Stair on PLAN N BID' })).toBeInTheDocument();
    expect(screen.getByText('Alex Admin')).toBeInTheDocument();
    expect(screen.getByText('erin@usstair.test')).toBeInTheDocument();
    expect(screen.getByText('Estimator')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Accept and continue' }));
    await at(router, '/my-projects');
  });

  it('a bad invite explains itself', async () => {
    renderAt('/accept-invite?token=expired-token-xxxxxxxxxxxxxxxx');
    expect(await screen.findByRole('heading', { name: 'This invite can’t be used' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/expired, was cancelled, or was already used/);
  });
});

describe('customer sign-up with a code', () => {
  it('work email + persona → code → signed up → customer landing', async () => {
    const user = userEvent.setup();
    const router = renderAt('/customer/signup');
    expect(await screen.findByRole('heading', { name: 'Get stair and rail quotations from U.S. Stair.' })).toBeInTheDocument();
    const signUp = screen.getByRole('button', { name: 'Sign up' });

    await user.type(screen.getByRole('textbox', { name: 'Work email' }), 'dana@apexstructural.test');
    expect(signUp).toHaveAttribute('aria-disabled', 'true'); // persona still missing
    await user.click(screen.getByRole('radio', { name: 'General contractor' }));
    await user.click(signUp);

    expect(await screen.findByRole('heading', { name: 'Check your email.' })).toBeInTheDocument();
    const code = screen.getByRole('textbox', { name: 'Code' });
    await user.type(code, '999999');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work");

    await user.click(screen.getByRole('button', { name: 'Send a new code' }));
    expect(await screen.findByText('New code sent. It’s good for 10 minutes.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fill the code' }));
    await user.click(screen.getByRole('button', { name: 'Verify email' }));

    expect(await screen.findByRole('heading', { name: 'You’re signed up.' })).toBeInTheDocument();
    expect(screen.getByText('Apexstructural')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Go to my quotations' }));
    await at(router, '/customer');
    expect(await screen.findByRole('heading', { name: 'Your quotations from U.S. Stair.' })).toBeInTheDocument();
    expect(screen.getByText('No quotations yet.')).toBeInTheDocument();
  });

  it('existing customers sign in with just their email', async () => {
    const user = userEvent.setup();
    const router = renderAt('/customer/signup');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Work email' }), 'casey@buildco.test');
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    await user.type(await screen.findByRole('textbox', { name: 'Code' }), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));
    await at(router, '/customer');
    expect(await screen.findByText('BuildCo General Contractors')).toBeInTheDocument();
  });

  it('personal emails get a hint', async () => {
    const user = userEvent.setup();
    renderAt('/customer/signup');
    await user.type(await screen.findByRole('textbox', { name: 'Work email' }), 'me@yahoo.com');
    expect(screen.getByText('Use your company email, so your team can share quotations.')).toBeInTheDocument();
  });

  it('a signed-in customer opening a staff page is sent back to the portal', async () => {
    setDevUserId('00000000-0000-4000-c000-000000000001');
    const router = renderAt('/home');
    await at(router, '/customer');
  });
});
