import type { ProjectCurrency, ProjectStatus } from '@/types/project';

export const FLAG_STATUSES = [
  'Open',
  'Under Review',
  'Reviewed — No Action',
  'Escalated Externally',
] as const;

export type FlagStatus = (typeof FLAG_STATUSES)[number];
export type FactorSeverity = 'LOW' | 'MEDIUM' | 'HIGH';

export interface ContributingFactor {
  capability: string;
  name: string;
  severity: FactorSeverity;
  metric_observed: string;
  narrative: string;
}

export interface AIFlagSummary {
  id: string;
  on_chain_id: number | null;
  risk_score: number;
  anomaly_types: string[];
  contributing_factors: ContributingFactor[];
  status: FlagStatus;
  created_at: string;
  project: { id: string; project_code: string; name: string; status: ProjectStatus };
}

export interface AIFlagDetail extends Omit<AIFlagSummary, 'project'> {
  trigger_event_type: string;
  tx_hash: string | null;
  disclaimer: string;
  project: AIFlagSummary['project'] & {
    category: string;
    city: string;
    state: string;
    currency: ProjectCurrency;
    total_budget: string;
    start_date: string;
    expected_end_date: string;
  };
}

export interface AIFlagListResponse {
  items: AIFlagSummary[];
  total: number;
  page: number;
  limit: number;
  disclaimer: string;
}
