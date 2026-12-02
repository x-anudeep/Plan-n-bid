import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { routes } from './routes';
import { SessionProvider } from './session/SessionProvider';

const router = createBrowserRouter(routes);

export function App() {
  return (
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  );
}
