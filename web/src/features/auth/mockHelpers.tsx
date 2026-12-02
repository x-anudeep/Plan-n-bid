import type { NavigateFunction } from 'react-router-dom';
import { isMockMode } from '../../app/api/client';

/**
 * Mock mode sends no email. These helpers stand in for "open the email".
 * They render only inside <DevOnly> (dev or mock builds).
 */
export function mockLinkHelper(navigate: NavigateFunction) {
  if (!isMockMode()) return null;
  return (
    <>
      <span>Mock mode: no email is sent.</span>
      <button
        type="button"
        className="btn"
        onClick={() => {
          void import('./mock').then(({ mockLastLinkToken }) => {
            const t = mockLastLinkToken();
            if (t) navigate(`/signin?link=${encodeURIComponent(t)}`);
          });
        }}
      >
        Open the sign-in link
      </button>
    </>
  );
}
