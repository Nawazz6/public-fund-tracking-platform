import type { ProjectActorSummary } from '@/types/project';

export type MilestoneStatus = 'Active' | 'Missed/Overdue' | 'Completed';

export interface Milestone {
  id: string;
  on_chain_id: number | null;
  project_id: string;
  name: string;
  deliverable_description: string;
  budget_portion: string;
  disbursed_amount: string;
  due_date: string;
  status: MilestoneStatus;
  physical_progress_pct: number;
  progress_entry_count: number;
  latest_progress_note: string | null;
  latest_progress_at: string | null;
  has_active_release?: boolean;
  latest_tx_hash: string | null;
  created_at: string;
  completed_at: string | null;
  missed_at: string | null;
}

export interface MilestoneListResponse {
  project_id: string;
  allocated_budget: string;
  total_milestone_budget: string;
  remaining_milestone_budget: string;
  project_physical_progress_pct: number;
  items: Milestone[];
  total: number;
}

export interface ProgressEntry {
  id: string;
  project_id: string;
  milestone_id: string;
  progress_percentage: number;
  description: string | null;
  recorded_by: string;
  recorder: ProjectActorSummary | null;
  created_at: string;
}

export interface CreateMilestonePayload {
  name: string;
  deliverable_description: string;
  budget_portion: string;
  due_date: string;
}

export interface RecordProgressPayload {
  progress_percentage: number;
  description: string;
}
