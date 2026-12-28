import type { AIFlagSummary, FactorSeverity } from '@/types/aiRisk';
import type { FundReleaseStatus, OfficerRecommendation } from '@/types/fundRelease';
import type { EscalationSummary, FindingListItem } from '@/types/investigation';
import type { MilestoneStatus } from '@/types/milestone';
import type { ProjectCurrency, ProjectStatus } from '@/types/project';
import type { Role } from '@/lib/roles';

export interface DashboardProject {
  id: string;
  project_code: string;
  name: string;
  status: ProjectStatus;
  currency: ProjectCurrency;
  total_budget: string;
  released_amount: string;
  financial_utilization_pct: number;
  physical_progress_pct: number;
  overdue_milestone_count: number;
}

export interface GovernmentProject extends DashboardProject {
  latest_risk_score: number | null;
  active_flag_count: number;
  highest_active_score: number | null;
  highest_active_severity: FactorSeverity | null;
}

export interface DashboardMilestone {
  id: string;
  name: string;
  project_id: string;
  project_name: string;
  due_date: string;
  status: MilestoneStatus;
  /** Negative while the due date is still ahead. */
  days_overdue: number;
}

export interface DashboardRelease {
  id: string;
  project_id: string;
  project_name: string;
  milestone_id: string;
  milestone_name: string;
  currency: ProjectCurrency;
  requested_amount: string;
  status: FundReleaseStatus;
  contractor_name: string;
  officer_recommendation: OfficerRecommendation | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface CurrencyTotal {
  currency: ProjectCurrency;
  total_budget: string;
  allocated_budget: string;
  released_amount: string;
}

export interface GovernmentDashboardData {
  active_project_count: number;
  pending_approval_count: number;
  active_flag_count: number;
  overdue_milestone_count: number;
  open_escalation_count: number;
  totals: CurrencyTotal[];
  projects: GovernmentProject[];
  pending_approvals: DashboardRelease[];
  overdue_milestones: DashboardMilestone[];
}

export interface OfficerDashboardData {
  active_project_count: number;
  pending_verification_count: number;
  due_soon_count: number;
  overdue_milestone_count: number;
  projects: DashboardProject[];
  pending_verifications: DashboardRelease[];
  due_soon_milestones: DashboardMilestone[];
  overdue_milestones: DashboardMilestone[];
}

export interface ContractorDashboardData {
  in_progress_count: number;
  approved_count: number;
  rejected_count: number;
  open_milestone_count: number;
  recent_releases: DashboardRelease[];
  releases_to_fix: DashboardRelease[];
  open_milestones: DashboardMilestone[];
}

export interface AuditorDashboardData {
  active_flag_count: number;
  open_escalation_count: number;
  finding_count: number;
  severity: { low: number; medium: number; high: number };
  flags: AIFlagSummary[];
  escalations: EscalationSummary[];
  findings: FindingListItem[];
}

export interface PlatformDashboardData {
  user_count: number;
  active_user_count: number;
  project_count: number;
  roles: { role: Role; active: number; inactive: number }[];
  system: { database: boolean; blockchain: boolean; ai_model: boolean };
}
