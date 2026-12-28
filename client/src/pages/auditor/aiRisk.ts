import type { BadgeProps } from '@/components/ui/badge';
import type { ContributingFactor, FactorSeverity, FlagStatus } from '@/types/aiRisk';

type BadgeVariant = NonNullable<BadgeProps['variant']>;

const SEVERITY_ORDER: FactorSeverity[] = ['LOW', 'MEDIUM', 'HIGH'];

export const SEVERITY: Record<FactorSeverity, { label: string; variant: BadgeVariant }> = {
  LOW: { label: 'Low', variant: 'neutral' },
  MEDIUM: { label: 'Medium', variant: 'warning' },
  HIGH: { label: 'High', variant: 'danger' },
};

export const FLAG_STATUS_VARIANT: Record<FlagStatus, BadgeVariant> = {
  Open: 'warning',
  'Under Review': 'outline',
  'Reviewed — No Action': 'neutral',
  'Escalated Externally': 'neutral',
};

/** Open and Under Review cases still need a finding. */
export function isActiveCase(status: FlagStatus): boolean {
  return status === 'Open' || status === 'Under Review';
}

const TRIGGER_LABELS: Record<string, string> = {
  MilestoneDefined: 'Milestone created',
  OfficerVerified: 'Officer verified a fund release',
  FundReleaseApproved: 'Fund release approved',
  ManualCheck: 'Manual check',
};

export function triggerLabel(trigger: string): string {
  return TRIGGER_LABELS[trigger] ?? trigger;
}

/** The Server grades each factor, so the Client never keeps its own score bands. */
export function highestSeverity(factors: ContributingFactor[]): FactorSeverity {
  return factors.reduce<FactorSeverity>(
    (highest, { severity }) =>
      SEVERITY_ORDER.indexOf(severity) > SEVERITY_ORDER.indexOf(highest) ? severity : highest,
    'LOW',
  );
}
