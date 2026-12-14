import { Navigate, useParams } from 'react-router-dom';
import { RequireAuth } from './guards';
import { homePathFor } from './redirects';
import { useSession } from './useSession';

/** Email links use role-neutral paths (/projects/:id, /bids/:id); send each role to its own page. */
function Resolve({ kind }: { kind: 'project' | 'bid' }) {
  const { session } = useSession();
  const { id = '' } = useParams();
  if (!session) return null;
  const home = homePathFor(session);
  if (home === '/pending') return <Navigate to={home} replace />;
  const target =
    kind === 'project'
      ? { client: `/client/projects/${id}`, vendor: `/vendor/projects/${id}` }[session.role as string]
      : { vendor: `/vendor/bids/${id}`, supplier: `/supplier/bids/${id}` }[session.role as string];
  return <Navigate to={target ?? home} replace />;
}

export function LinkResolver({ kind }: { kind: 'project' | 'bid' }) {
  return (
    <RequireAuth>
      <Resolve kind={kind} />
    </RequireAuth>
  );
}
