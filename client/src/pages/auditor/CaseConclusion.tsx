import { ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatDateTime } from '@/lib/format';
import { isActiveCase } from '@/pages/auditor/aiRisk';
import { FindingForm } from '@/pages/auditor/FindingForm';
import type { FlagStatus } from '@/types/aiRisk';
import type { CaseRef, FindingSummary } from '@/types/investigation';

interface CaseConclusionProps {
  status: FlagStatus;
  finding: FindingSummary | null;
  caseRef: CaseRef;
  projectId: string;
  onCaseChanged: () => void;
}

/** The finding form while a case is under review, or the recorded finding once it is closed. */
export function CaseConclusion({ status, finding, ...form }: CaseConclusionProps) {
  if (isActiveCase(status)) return <FindingForm {...form} />;
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-medium">This case is closed: {finding?.outcome ?? status}</p>
            {finding ? (
              <p className="text-sm text-muted-foreground">
                Recorded by {finding.auditor.full_name} on {formatDateTime(finding.created_at)}
              </p>
            ) : null}
          </div>
        </div>
        {finding ? (
          <Button variant="secondary" size="sm" asChild>
            <Link to={`/findings/${finding.id}`}>
              View finding
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
