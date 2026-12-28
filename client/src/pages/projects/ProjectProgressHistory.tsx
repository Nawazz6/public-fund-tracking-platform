import { useCallback } from 'react';
import { ProgressChart } from '@/components/charts/ProgressChart';
import { LoadError } from '@/components/shared/LoadError';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import type { ProgressPoint } from '@/types/project';

interface ProjectProgressHistoryProps {
  projectId: string;
  /** The internal or the public endpoint. Must keep the same identity between renders. */
  fetchHistory: (projectId: string) => Promise<ProgressPoint[]>;
}

export function ProjectProgressHistory({ projectId, fetchHistory }: ProjectProgressHistoryProps) {
  const load = useCallback(() => fetchHistory(projectId), [fetchHistory, projectId]);
  const { data, error, reload } = useAsyncData(load, 'The chart could not be loaded.');
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton className="h-72" />;
  return <ProgressChart points={data} />;
}
