import type { DocumentRecord } from '@/types/document';
import type { MilestoneStatus } from '@/types/milestone';
import type { ProjectActorSummary, ProjectCurrency, ProjectStatus } from '@/types/project';

export type FundReleaseStatus =
  | 'Pending'
  | 'Under Review'
  | 'Pending Admin Decision'
  | 'Approved'
  | 'Rejected';

export type OfficerRecommendation = 'Recommended' | 'Rejected';

export const FUND_RELEASE_STATUSES: readonly FundReleaseStatus[] = [
  'Pending',
  'Under Review',
  'Pending Admin Decision',
  'Approved',
  'Rejected',
] as const;

export const UNRESOLVED_FUND_RELEASE_STATUSES: readonly FundReleaseStatus[] = [
  'Pending',
  'Under Review',
  'Pending Admin Decision',
] as const;

export interface FundReleaseProjectSummary {
  id: string;
  on_chain_id: number | null;
  project_code: string;
  name: string;
  currency: ProjectCurrency;
  status: ProjectStatus;
  assigned_officer_id: string | null;
}

export interface FundReleaseMilestoneSummary {
  id: string;
  on_chain_id: number | null;
  name: string;
  budget_portion: string;
  disbursed_amount: string;
  remaining_budget: string;
  status: MilestoneStatus;
}

export interface FundRelease {
  id: string;
  on_chain_id: number | null;
  project_id: string;
  milestone_id: string;
  contractor_id: string;
  contractor_wallet: string;
  requested_amount: string;
  approved_amount: string;
  status: FundReleaseStatus;
  officer_recommendation: OfficerRecommendation | null;
  officer_notes: string | null;
  rejection_reason: string | null;
  tx_hash: string | null;
  created_at: string;
  verified_at: string | null;
  decided_at: string | null;
  contractor: ProjectActorSummary | null;
  project: FundReleaseProjectSummary | null;
  milestone: FundReleaseMilestoneSummary | null;
  evidence_documents: DocumentRecord[];
  officer_report_document: DocumentRecord | null;
}

export interface FundReleaseListResponse {
  items: FundRelease[];
  total: number;
  page: number;
  page_size: number;
}

export interface FundReleaseCreatePayload {
  milestone_id: string;
  requested_amount: string;
  tx_hash: string;
  document_ids: string[];
}

export interface FundReleaseVerifyPayload {
  recommendation: OfficerRecommendation;
  report_document_id: string;
  notes?: string | null;
}

export interface FundReleaseRejectPayload {
  reason: string;
}

export interface FundReleaseListParams {
  project_id?: string;
  milestone_id?: string;
  status?: FundReleaseStatus;
  page?: number;
  page_size?: number;
}
