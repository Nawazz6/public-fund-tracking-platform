import type { FlaggedProject, FlaggedProjectDetail, FlagStatus } from '@/types/aiRisk';
import type { DocumentRecord } from '@/types/document';
import type { ProjectActorSummary } from '@/types/project';

export const AUDIT_OUTCOMES = [
  'Reviewed — No Action Required',
  'Escalated to External Authorities',
] as const;

export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export interface LinkedFlag {
  id: string;
  on_chain_id: number | null;
  risk_score: number;
  status: FlagStatus;
}

export interface LinkedEscalation {
  id: string;
  reason: string;
  status: FlagStatus;
  created_at: string;
  escalator: ProjectActorSummary;
}

export interface FindingSummary {
  id: string;
  on_chain_id: number | null;
  outcome: AuditOutcome;
  auditor: ProjectActorSummary;
  auditor_wallet: string;
  report_ipfs_cid: string;
  tx_hash: string;
  created_at: string;
}

export interface EscalationSummary extends LinkedEscalation {
  project: FlaggedProject;
  flag: LinkedFlag | null;
  finding_id: string | null;
}

export interface EscalationDetail extends Omit<EscalationSummary, 'project'> {
  project: FlaggedProjectDetail;
  finding: FindingSummary | null;
}

export interface EscalationListResponse {
  items: EscalationSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface EscalationCreatePayload {
  project_id: string;
  reason: string;
  flag_id?: string;
}

/** A finding is about exactly one case: an AI flag or an escalation. */
export type CaseRef = { flag_id: string } | { escalation_id: string };

export type FindingPayload = CaseRef & {
  outcome: AuditOutcome;
  report_narrative: string;
  report_document_id: string;
};

export type SignedFindingPayload = FindingPayload & { finding_id: number; tx_hash: string };

export interface PreparedFinding {
  project_id: number;
  finding_id: number;
  flag_id: number;
  finding_outcome: 0 | 1;
  report_cid: string;
}

export interface FindingListItem {
  id: string;
  outcome: AuditOutcome;
  created_at: string;
  auditor: ProjectActorSummary;
  project: FlaggedProject;
  report_ipfs_cid: string;
  is_published: boolean;
}

export interface FindingListResponse {
  items: FindingListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface FindingDetail extends FindingSummary {
  report_narrative: string;
  is_published: boolean;
  public_summary: string | null;
  published_at: string | null;
  publisher: ProjectActorSummary | null;
  report_document: DocumentRecord | null;
  project: FlaggedProjectDetail;
  flag: LinkedFlag | null;
  escalation_reasons: string[];
}
