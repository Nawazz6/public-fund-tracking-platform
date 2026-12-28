import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { PageHeader } from '@/components/shared/PageHeader';
import { Pagination } from '@/components/shared/Pagination';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDate, formatDateTime } from '@/lib/format';
import { FLAG_STATUS_VARIANT, highestSeverity, SEVERITY } from '@/pages/auditor/aiRisk';
import { EscalationList } from '@/pages/escalations/EscalationList';
import { aiRiskService } from '@/services/aiRiskService';
import { FLAG_STATUSES, type FlagStatus } from '@/types/aiRisk';

type StatusFilter = 'ALL' | FlagStatus;

function FlagList({ status }: { status?: FlagStatus }) {
  const [page, setPage] = useState(1);
  const load = useCallback(() => aiRiskService.listFlags({ page, status }), [page, status]);
  const { data, error, reload } = useAsyncData(load, 'Failed to load AI risk flags.');

  return (
    <div className="flex flex-col gap-6">
      <AIDisclaimer />
      <Card className="overflow-hidden">
        {error ? (
          <LoadError message={error} onRetry={() => void reload()} />
        ) : data === null ? (
          <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading flags">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title={status ? 'No flags with this status' : 'No AI risk flags'}
            description={
              status
                ? 'Choose another status to see more flags.'
                : 'Projects are checked when a milestone is created and when a fund release is verified or approved.'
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
      {data ? (
        <Pagination
          label="Risk queue pages"
          page={page}
          total={data.total}
          limit={data.limit}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}

export function RiskQueuePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'escalations' ? 'escalations' : 'flags';
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const status = filter === 'ALL' ? undefined : filter;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Risk queue"
        description="Cases waiting for your review: AI flags, highest risk first, and concerns sent by the Government Admin."
        actions={
          <Select value={filter} onValueChange={(value) => setFilter(value as StatusFilter)}>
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
      <Tabs
        value={tab}
        onValueChange={(value) =>
          setSearchParams(value === 'escalations' ? { tab: value } : {}, { replace: true })
        }
      >
        <TabsList>
          <TabsTrigger value="flags">AI flags</TabsTrigger>
          <TabsTrigger value="escalations">Escalations</TabsTrigger>
        </TabsList>
        {/* Keyed by filter so a new filter starts on page 1 */}
        <TabsContent value="flags">
          <FlagList key={filter} status={status} />
        </TabsContent>
        <TabsContent value="escalations">
          <EscalationList key={filter} status={status} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
