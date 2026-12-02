import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app/theme.css';

function Root() {
  return <div style={{ padding: 40 }} className="disp">PLAN-N-BID</div>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
