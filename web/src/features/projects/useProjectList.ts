import { useCallback, useEffect, useRef, useState } from 'react';
import { projectsApi, type Project, type ProjectCounts, type ProjectFilters } from './api';
import { errorMessage } from './ui';

/** Loads GET /projects for `filters`, with "Load more" paging and in-place updates. */
export function useProjectList(filters: Omit<ProjectFilters, 'cursor'>) {
  const [items, setItems] = useState<Project[]>([]);
  const [counts, setCounts] = useState<ProjectCounts | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(filters);
  const current = useRef(key);

  const load = useCallback(async () => {
    current.current = key;
    setLoading(true);
    try {
      const page = await projectsApi.list(JSON.parse(key) as ProjectFilters);
      if (current.current !== key) return;
      setItems(page.items);
      setCursor(page.next_cursor);
      setCounts(page.counts ?? null);
      setError(null);
    } catch (e) {
      if (current.current === key) setError(errorMessage(e));
    } finally {
      if (current.current === key) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = useCallback(async () => {
    if (!cursor) return;
    setLoading(true);
    try {
      const page = await projectsApi.list({ ...(JSON.parse(key) as ProjectFilters), cursor });
      if (current.current !== key) return;
      setItems((xs) => [...xs, ...page.items]);
      setCursor(page.next_cursor);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [cursor, key]);

  const replace = useCallback((p: Project) => setItems((xs) => xs.map((x) => (x.id === p.id ? p : x))), []);

  return { items, counts, loading, error, hasMore: !!cursor, loadMore, reload: load, replace };
}
