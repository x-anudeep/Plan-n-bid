import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom';
import { routes } from './routes';
import { DevUserMenu, devToolsEnabled } from './session/DevUserMenu';
import { SessionProvider } from './session/SessionProvider';

/** Every page, plus the mock persona picker when VITE_MOCK=1. */
function Root() {
  return (
    <>
      <Outlet />
      {devToolsEnabled() && <DevUserMenu />}
    </>
  );
}

const router = createBrowserRouter([{ element: <Root />, children: routes }]);

export function App() {
  return (
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  );
}
