import { FileCheck2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { Pagination } from '@/components/shared/Pagination';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDate, truncateHex } from '@/lib/format';
import { investigationService } from '@/services/investigationService';

/** Audit findings of one project, for the Government Admin and the Auditor (FRD-DASH-004). */
export function ProjectFindings({ projectId }: { projectId: string }) {
  const [page, setPage] = useState(1);
  const load = useCallback(
    () => investigationService.listFindings(page, projectId),
    [page, projectId],
  );
  const { data, error, reload } = useAsyncData(load, 'Audit findings could not be loaded.');

  return (
    <Card>
      <CardHeader>
        <CardTitle>Audit findings</CardTitle>
        <CardDescription>Conclusions the Auditor signed for this project.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error ? (
          <LoadError message={error} onRetry={() => void reload()} />
        ) : !data ? (
          <Skeleton className="h-32" />
        ) : data.items.length === 0 ? (
          <EmptyState icon={FileCheck2} title="No audit findings yet" className="py-6" />
        ) : (
          <ul className="divide-y">
            {data.items.map((finding) => (
              <li key={finding.id} className="flex flex-col gap-1 py-3.5 first:pt-0 last:pb-0">
                <Link
                  to={`/findings/${finding.id}`}
                  className="w-fit rounded-sm text-sm font-medium transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {finding.outcome}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {finding.auditor.full_name} · {formatDate(finding.created_at)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Report CID{' '}
                  <span className="font-mono text-audit" title={finding.report_ipfs_cid}>
                    {truncateHex(finding.report_ipfs_cid)}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        )}
        {data ? (
          <Pagination
            label="Finding pages"
            page={page}
            total={data.total}
            limit={data.limit}
            onPageChange={setPage}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
