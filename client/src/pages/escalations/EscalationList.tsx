import { ArrowUpRight, Flag } from 'lucide-react';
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
import { useAuth } from '@/hooks/useAuth';
import { formatDate, formatDateTime } from '@/lib/format';
import { FLAG_STATUS_VARIANT, isActiveCase } from '@/pages/auditor/aiRisk';
import { investigationService } from '@/services/investigationService';
import type { FlagStatus } from '@/types/aiRisk';
import type { EscalationSummary } from '@/types/investigation';

const LONG_REASON = 160;

function Reason({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > LONG_REASON;
  return (
    <div className="flex flex-col items-start gap-1">
      <p className="whitespace-pre-wrap break-words">
        {isLong && !expanded ? `${text.slice(0, LONG_REASON).trimEnd()}…` : text}
      </p>
      {isLong ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
          className="text-xs font-medium text-accent hover:underline"
        >
          {expanded ? 'Show less' : 'Read full reason'}
        </button>
      ) : null}
    </div>
  );
}

function RowAction({ item, isAuditor }: { item: EscalationSummary; isAuditor: boolean }) {
  const isActive = isActiveCase(item.status);
  let link: { to: string; label: string } | null = null;
  if (isActive && isAuditor) {
    const joint = item.flag && isActiveCase(item.flag.status);
    link = {
      to: joint ? `/auditor/investigate/${item.flag!.id}` : `/auditor/escalations/${item.id}`,
      label: 'Investigate',
    };
  } else if (item.finding_id) {
    link = { to: `/findings/${item.finding_id}`, label: 'View finding' };
  }
  if (!link) return <span className="text-sm text-muted-foreground">Awaiting Auditor</span>;
  return (
    <Button variant="ghost" size="sm" asChild>
      <Link to={link.to} aria-label={`${link.label} for ${item.project.name}`}>
        {link.label}
        <ArrowUpRight className="size-3.5" aria-hidden="true" />
      </Link>
    </Button>
  );
}

/** Every escalation, for the Government Admin who sent it and the Auditor who reviews it. */
export function EscalationList({ status }: { status?: FlagStatus }) {
  const { user } = useAuth();
  const isAuditor = user?.role === 'AUDITOR';
  const [page, setPage] = useState(1);
  const load = useCallback(
    () => investigationService.listEscalations({ page, status }),
    [page, status],
  );
  const { data, error, reload } = useAsyncData(load, 'Failed to load escalations.');

  return (
    <div className="flex flex-col gap-6">
      <Card className="overflow-hidden">
        {error ? (
          <LoadError message={error} onRetry={() => void reload()} />
        ) : data === null ? (
          <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading escalations">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={Flag}
            title={status ? 'No escalations with this status' : 'No escalations yet'}
            description={
              status
                ? 'Choose another status to see more escalations.'
                : isAuditor
                  ? 'Concerns sent by a Government Admin will appear here.'
                  : 'Open an Active project and choose Escalate to Auditor to send a concern.'
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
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
                    <Reason text={item.reason} />
                    <p
                      className="mt-1 text-xs tabular-nums text-muted-foreground"
                      title={formatDateTime(item.created_at)}
                    >
                      Sent {formatDate(item.created_at)} by {item.escalator.full_name}
                    </p>
                    {item.flag ? (
                      <p className="text-xs tabular-nums text-muted-foreground">
                        Linked to AI flag, risk score {item.flag.risk_score}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <Badge variant={FLAG_STATUS_VARIANT[item.status]}>{item.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <RowAction item={item} isAuditor={isAuditor} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {data ? (
        <Pagination
          label="Escalation pages"
          page={page}
          total={data.total}
          limit={data.limit}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}
