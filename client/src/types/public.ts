import type { AuditOutcome } from '@/types/investigation';
import type { MilestoneStatus } from '@/types/milestone';
import type { ProjectCurrency } from '@/types/project';

export const PUBLIC_PROJECT_STATUSES = ['Active', 'Completed'] as const;

export type PublicProjectStatus = (typeof PUBLIC_PROJECT_STATUSES)[number];

export interface PublicProject {
  id: string;
  project_code: string;
  name: string;
  category: string;
  state: string;
  city: string;
  region_district: string;
  status: PublicProjectStatus;
  currency: ProjectCurrency;
  total_budget: string;
  released_amount: string;
  financial_utilization_pct: number;
  physical_progress_pct: number;
  overdue_milestone_count: number;
}

export interface PublicProjectList {
  items: PublicProject[];
  total: number;
  page: number;
  limit: number;
}

export interface PublicProjectDetail extends PublicProject {
  description: string;
  site_address: string;
  allocated_budget: string;
  milestones: { name: string; due_date: string; status: MilestoneStatus }[];
}

export type PublicEventType =
  | 'ProjectCreated'
  | 'BudgetAllocated'
  | 'FundReleaseApproved'
  | 'AuditFindingRecorded'
  | 'ProjectCompleted';

export interface PublicTimelineEvent {
  event_type: PublicEventType;
  occurred_at: string;
  block_number: number;
  amount: string | null;
  milestone_name: string | null;
  outcome: AuditOutcome | null;
}

export interface PublicTimeline {
  currency: ProjectCurrency;
  items: PublicTimelineEvent[];
  total: number;
  page: number;
  limit: number;
}

export interface PublicAuditSummary {
  outcome: AuditOutcome;
  summary: string;
  audited_at: string;
}

export interface PublicOverview {
  project_count: number;
  completed_count: number;
  overdue_project_count: number;
  totals: { currency: ProjectCurrency; total_budget: string; released_amount: string }[];
  cities: string[];
  regions: string[];
  categories: string[];
}

export interface PublicProjectFilters {
  search?: string;
  region?: string;
  category?: string;
  status?: PublicProjectStatus;
  overdue?: true;
  page: number;
}
