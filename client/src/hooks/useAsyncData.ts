import { useCallback, useEffect, useRef, useState } from 'react';
import { extractApiError } from '@/services/api';

/**
 * Loads data on mount and whenever `load` changes, ignoring responses that arrive too late.
 * `reload({ silent: true })` keeps the current data (and any form below it) on screen.
 */
export function useAsyncData<T>(load: () => Promise<T>, fallbackError: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const reload = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const request = ++requestRef.current;
      setError(null);
      if (!silent) setData(null);
      try {
        const response = await load();
        if (requestRef.current === request) setData(response);
      } catch (err) {
        if (requestRef.current === request) setError(extractApiError(err, fallbackError).message);
      }
    },
    [load, fallbackError],
  );

  useEffect(() => {
    void reload();
    return () => {
      requestRef.current += 1;
    };
  }, [reload]);

  return { data, error, reload };
}
