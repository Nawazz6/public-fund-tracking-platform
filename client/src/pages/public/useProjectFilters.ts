import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PUBLIC_PROJECT_STATUSES } from '@/types/public';

type FilterName = 'search' | 'region' | 'category' | 'status' | 'overdue' | 'page';

/** Search and filters live in the address bar, so Back returns to the same results. */
export function useProjectFilters() {
  const [params, setParams] = useSearchParams();

  const filters = useMemo(() => {
    const page = Number(params.get('page'));
    return {
      search: params.get('search') ?? '',
      region: params.get('region') ?? '',
      category: params.get('category') ?? '',
      status: PUBLIC_PROJECT_STATUSES.find((value) => value === params.get('status')),
      overdue: params.get('overdue') === '1',
      page: Number.isInteger(page) && page > 0 ? page : 1,
    };
  }, [params]);

  const update = useCallback(
    (changes: Partial<Record<FilterName, string>>, replace = false) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          // Any new filter starts again from the first page
          next.delete('page');
          for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace, preventScrollReset: true },
      );
    },
    [setParams],
  );

  return { filters, update };
}

/** Brings the results into view, unless they can already be seen. */
export function revealProjects() {
  const projects = document.getElementById('projects');
  if (projects && projects.getBoundingClientRect().top > window.innerHeight * 0.75) {
    projects.scrollIntoView?.();
  }
}
