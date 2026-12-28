import { FileCheck2, Flag, ShieldCheck } from 'lucide-react';
import { SegmentBar } from '@/components/charts/SegmentBar';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/format';
import { FLAG_STATUS_VARIANT, highestSeverity, SEVERITY } from '@/pages/auditor/aiRisk';
import { DashboardFrame, RowList, RowText, Section, StatGrid } from '@/pages/dashboard/parts';
import { dashboardService } from '@/services/dashboardService';

export function AuditorDashboard() {
  return (
    <DashboardFrame
      title="Audit workload"
      description="AI flags and escalations waiting for your review, and your recorded findings."
      load={dashboardService.auditor}
    >
      {(data) => (
        <>
          <StatGrid
            label="Key numbers"
            items={[
              { label: 'Open AI flags', value: data.active_flag_count, to: '/auditor/queue' },
              {
                label: 'Open escalations',
                value: data.open_escalation_count,
                to: '/auditor/queue?tab=escalations',
              },
              {
                label: 'Findings recorded',
                value: data.finding_count,
                to: '/escalations?tab=findings',
              },
            ]}
          />

          <Section
            title="AI flags to review"
            description="Highest score first."
            link={{ to: '/auditor/queue', label: 'Risk queue' }}
          >
            <div className="flex flex-col gap-5 border-b p-5">
              <AIDisclaimer />
              {data.active_flag_count > 0 ? (
                <SegmentBar
                  segments={[
                    {
                      label: 'High',
                      value: data.severity.high,
                      display: String(data.severity.high),
                      tone: 'high',
                    },
                    {
                      label: 'Medium',
                      value: data.severity.medium,
                      display: String(data.severity.medium),
                      tone: 'medium',
                    },
                    {
                      label: 'Low',
                      value: data.severity.low,
                      display: String(data.severity.low),
                      tone: 'low',
                    },
                  ]}
                />
              ) : null}
            </div>
            <RowList
              items={data.flags}
              empty={{
                icon: ShieldCheck,
                title: 'No flags to review',
                description: 'New AI flags appear here as projects are checked.',
              }}
            >
              {(flag) => {
                const severity = SEVERITY[highestSeverity(flag.contributing_factors)];
                const reasons = flag.contributing_factors
                  .filter((factor) => flag.anomaly_types.includes(factor.capability))
                  .map((factor) => factor.name);
                return (
                  <>
                    <span className="w-9 text-xl font-medium tabular-nums">
                      <span className="sr-only">Risk score </span>
                      {flag.risk_score}
                    </span>
                    <RowText to={`/auditor/investigate/${flag.id}`} title={flag.project.name}>
                      {reasons.join(', ') || 'Unusual pattern'} · {formatDate(flag.created_at)}
                    </RowText>
                    <Badge variant={severity.variant}>{severity.label}</Badge>
                    <Badge variant={FLAG_STATUS_VARIANT[flag.status]}>{flag.status}</Badge>
                  </>
                );
              }}
            </RowList>
          </Section>

          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Section
              title="Escalations to review"
              link={{ to: '/auditor/queue?tab=escalations', label: 'All escalations' }}
            >
              <RowList
                items={data.escalations}
                empty={{
                  icon: Flag,
                  title: 'No escalations to review',
                  description: 'Concerns sent by a Government Admin appear here.',
                }}
              >
                {(escalation) => (
                  <>
                    <RowText
                      to={`/auditor/escalations/${escalation.id}`}
                      title={escalation.project.name}
                    >
                      <span className="line-clamp-2">{escalation.reason}</span>
                    </RowText>
                    <Badge variant={FLAG_STATUS_VARIANT[escalation.status]}>
                      {escalation.status}
                    </Badge>
                  </>
                )}
              </RowList>
            </Section>
            <Section
              title="Latest findings"
              link={{ to: '/escalations?tab=findings', label: 'All findings' }}
            >
              <RowList
                items={data.findings}
                empty={{
                  icon: FileCheck2,
                  title: 'No findings yet',
                  description: 'Findings appear here once you sign them.',
                }}
              >
                {(finding) => (
                  <>
                    <RowText to={`/findings/${finding.id}`} title={finding.project.name}>
                      {finding.outcome}
                    </RowText>
                    <span className="text-sm tabular-nums text-muted-foreground">
                      {formatDate(finding.created_at)}
                    </span>
                  </>
                )}
              </RowList>
            </Section>
          </div>
        </>
      )}
    </DashboardFrame>
  );
}
