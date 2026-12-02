import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { routes } from './routes';
import { SessionProvider } from './session/SessionProvider';
import { Mailbox } from '../features/auth/Mailbox';

const router = createBrowserRouter(routes);

export function App() {
  return (
    <SessionProvider>
      <RouterProvider router={router} />
      {/* Desktop build only: emails are shown in-app. */}
      {import.meta.env.VITE_MAILBOX === '1' && <Mailbox />}
    </SessionProvider>
  );
}
