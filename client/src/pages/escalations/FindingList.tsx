import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { Pagination } from '@/components/shared/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDate, formatDateTime } from '@/lib/format';
import { investigationService } from '@/services/investigationService';

/** Every recorded audit finding, including those that began with an AI flag only. */
export function FindingList() {
  const [page, setPage] = useState(1);
  const load = useCallback(() => investigationService.listFindings(page), [page]);
  const { data, error, reload } = useAsyncData(load, 'Failed to load findings.');

  return (
    <div className="flex flex-col gap-6">
      <Card className="overflow-hidden">
        {error ? (
          <LoadError message={error} onRetry={() => void reload()} />
        ) : data === null ? (
          <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading findings">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No findings yet"
            description="Findings appear here once the Auditor signs them."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Outcome</TableHead>
                <TableHead>Public site</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <Link
                        to={`/projects/${item.project.id}/manage`}
                        className="font-medium transition-colors hover:text-accent"
                      >
                        {item.project.name}
                      </Link>
                      <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {item.project.project_code}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="min-w-[200px]">
                    <p>{item.outcome}</p>
                    <p
                      className="mt-1 text-xs tabular-nums text-muted-foreground"
                      title={formatDateTime(item.created_at)}
                    >
                      Recorded {formatDate(item.created_at)} by {item.auditor.full_name}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant={item.is_published ? 'success' : 'neutral'}>
                      {item.is_published ? 'Published' : 'Not published'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" asChild>
                      <Link
                        to={`/findings/${item.id}`}
                        aria-label={`View finding for ${item.project.name}`}
                      >
                        View finding
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {data ? (
        <Pagination
          label="Finding pages"
          page={page}
          total={data.total}
          limit={data.limit}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}
