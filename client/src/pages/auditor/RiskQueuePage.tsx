import { AlertCircle, ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatDateTime } from '@/lib/format';
import { FLAG_STATUS_VARIANT, highestSeverity, SEVERITY } from '@/pages/auditor/aiRisk';
import { aiRiskService } from '@/services/aiRiskService';
import { extractApiError } from '@/services/api';
import { FLAG_STATUSES, type AIFlagListResponse, type FlagStatus } from '@/types/aiRisk';

type StatusFilter = 'ALL' | FlagStatus;

export function RiskQueuePage() {
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AIFlagListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setError(null);
    setData(null);
    try {
      const response = await aiRiskService.listFlags({
        page,
        status: status === 'ALL' ? undefined : status,
      });
      if (requestRef.current === request) setData(response);
    } catch (err) {
      if (requestRef.current === request) {
        setError(extractApiError(err, 'Failed to load AI risk flags.').message);
      }
    }
  }, [page, status]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Risk queue"
        description="Projects the AI flagged for your review, highest risk first."
        actions={
          <Select
            value={status}
            onValueChange={(value) => {
              setStatus(value as StatusFilter);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[200px]" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              {FLAG_STATUSES.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <AIDisclaimer />

      <Card className="overflow-hidden">
        {error ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <AlertCircle className="size-6 text-danger" aria-hidden="true" />
            <p className="text-sm text-danger">{error}</p>
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : data === null ? (
          <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading flags">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title={status === 'ALL' ? 'No AI risk flags' : 'No flags with this status'}
            description={
              status === 'ALL'
                ? 'Projects are checked when a milestone is created and when a fund release is verified or approved.'
                : 'Choose another status to see more flags.'
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Risk score</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Why it was flagged</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Flagged</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((flag) => {
                const severity = SEVERITY[highestSeverity(flag.contributing_factors)];
                const reasons = flag.contributing_factors
                  .filter((factor) => flag.anomaly_types.includes(factor.capability))
                  .map((factor) => factor.name);
                return (
                  <TableRow key={flag.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-medium tabular-nums">{flag.risk_score}</span>
                        <Badge variant={severity.variant}>{severity.label}</Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <Link
                          to={`/auditor/investigate/${flag.id}`}
                          className="font-medium transition-colors hover:text-accent"
                        >
                          {flag.project.name}
                        </Link>
                        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {flag.project.project_code}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="min-w-[140px]">{reasons.join(', ')}</TableCell>
                    <TableCell>
                      <Badge variant={FLAG_STATUS_VARIANT[flag.status]}>{flag.status}</Badge>
                    </TableCell>
                    <TableCell
                      className="whitespace-nowrap tabular-nums text-subtle"
                      title={formatDateTime(flag.created_at)}
                    >
                      {formatDate(flag.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" asChild>
                        <Link
                          to={`/auditor/investigate/${flag.id}`}
                          aria-label={`View flag for ${flag.project.name}`}
                        >
                          View
                          <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {data && pageCount > 1 ? (
        <nav aria-label="Risk queue pages" className="flex items-center justify-between gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
          >
            Previous
          </Button>
          <span className="text-sm tabular-nums text-muted-foreground">
            Page {page} of {pageCount}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= pageCount}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
