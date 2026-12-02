import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app/theme.css';
import { App } from './app/App';

// Mock mode: load each feature's mock handlers before the first request.
if (import.meta.env.VITE_MOCK === '1') {
  await import('./features/auth/mock');
  await import('./features/team/mock');
  await import('./features/projects/mock');
  await import('./features/onboarding/mock');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
