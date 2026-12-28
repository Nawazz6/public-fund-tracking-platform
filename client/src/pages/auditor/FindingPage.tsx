import { CheckCircle2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
import { Detail } from '@/components/shared/Detail';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EvidenceCard } from '@/components/shared/EvidenceCard';
import { LoadError } from '@/components/shared/LoadError';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { useAuth } from '@/hooks/useAuth';
import { formatDateTime, truncateHex } from '@/lib/format';
import { PublicSummaryCard } from '@/pages/escalations/PublicSummaryCard';
import { investigationService } from '@/services/investigationService';
import type { DocumentRecord } from '@/types/document';
import type { FindingDetail } from '@/types/investigation';

/** A recorded audit finding, for the Auditor and the Government Admin. */
export function FindingPage() {
  const { findingId = '' } = useParams();
  const { user } = useAuth();
  const justRecorded = Boolean((useLocation().state as { recorded?: boolean } | null)?.recorded);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const load = useCallback(() => investigationService.getFinding(findingId), [findingId]);
  const { data: loaded, error, reload } = useAsyncData(load, 'Failed to load this finding.');
  // What the Server returned after publishing, so the page needs no second request
  const [saved, setSaved] = useState<FindingDetail | null>(null);
  const finding = saved?.id === findingId ? saved : loaded;
  const isGovAdmin = user?.role === 'GOVERNMENT_ADMIN';

  if (error) {
    return (
      <Card>
        <LoadError message={error} onRetry={() => void reload()} />
      </Card>
    );
  }
  if (!finding) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading finding">
        <Skeleton className="h-14 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const { project, flag } = finding;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Audit finding"
        description={`${project.project_code} · ${project.name}`}
        actions={
          <Button variant="secondary" size="sm" asChild>
            <Link to={`/projects/${project.id}/manage?tab=audit-trail`}>Audit trail</Link>
          </Button>
        }
      />

      {justRecorded ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm"
        >
          <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
          Your finding is recorded on the blockchain and the case is closed.
        </div>
      ) : null}
      {flag ? <AIDisclaimer /> : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{finding.outcome}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <p className="max-w-prose whitespace-pre-wrap break-words text-sm">
                {finding.report_narrative}
              </p>
              {finding.escalation_reasons.length > 0 ? (
                <div className="flex flex-col gap-2 border-t pt-5">
                  <h2 className="text-sm font-medium">Concern from the Government Admin</h2>
                  {finding.escalation_reasons.map((reason, index) => (
                    <p
                      key={index}
                      className="max-w-prose whitespace-pre-wrap break-words text-sm text-subtle"
                    >
                      {reason}
                    </p>
                  ))}
                </div>
              ) : null}
              {finding.report_document ? (
                <div className="flex flex-col gap-2 border-t pt-5">
                  <h2 className="text-sm font-medium">Audit report</h2>
                  <EvidenceCard document={finding.report_document} onPreview={setPreviewDoc} />
                </div>
              ) : null}
            </CardContent>
          </Card>
          {isGovAdmin ? (
            <PublicSummaryCard key={finding.id} finding={finding} onChanged={setSaved} />
          ) : null}
        </div>

        <Card>
          <CardContent className="pt-5">
            <dl className="flex flex-col gap-4">
              <Detail label="Auditor">{finding.auditor.full_name}</Detail>
              <Detail label="Recorded on">{formatDateTime(finding.created_at)}</Detail>
              <Detail label="Public site">
                {finding.is_published ? 'Published' : 'Not published'}
              </Detail>
              <Detail label="AI flag">
                {!flag ? (
                  'None'
                ) : user?.role === 'AUDITOR' ? (
                  <Link
                    to={`/auditor/investigate/${flag.id}`}
                    className="text-accent hover:underline"
                  >
                    Risk score {flag.risk_score}
                  </Link>
                ) : (
                  `Risk score ${flag.risk_score}`
                )}
              </Detail>
              <Detail label="Blockchain finding number">{finding.on_chain_id}</Detail>
              <Detail label="Signed by wallet">
                <span className="font-mono text-xs" title={finding.auditor_wallet}>
                  {truncateHex(finding.auditor_wallet, 8, 6)}
                </span>
              </Detail>
              <Detail label="Blockchain transaction">
                <span className="font-mono text-xs" title={finding.tx_hash}>
                  {truncateHex(finding.tx_hash)}
                </span>
              </Detail>
            </dl>
          </CardContent>
        </Card>
      </div>

      <DocumentPreviewModal
        document={previewDoc}
        open={previewDoc !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewDoc(null);
        }}
      />
    </div>
  );
}
