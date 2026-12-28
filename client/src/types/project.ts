export type ProjectStatus = 'Draft' | 'Active' | 'Completed';

export const PROJECT_STATUSES: readonly ProjectStatus[] = ['Draft', 'Active', 'Completed'] as const;

export type ProjectCurrency = 'INR' | 'USD';

export const PROJECT_CURRENCIES: readonly { code: ProjectCurrency; label: string }[] = [
  { code: 'INR', label: 'INR (₹)' },
  { code: 'USD', label: 'USD ($)' },
] as const;

export const APPROVED_PROJECT_CATEGORIES = [
  'Roads',
  'Healthcare',
  'Education',
  'Water',
  'Energy',
  'Sanitation',
  'Public Buildings',
  'Transport',
] as const;

export type ProjectCategory = (typeof APPROVED_PROJECT_CATEGORIES)[number];

export interface ProjectActorSummary {
  id: string;
  full_name: string;
  email: string;
}

export interface OfficerOption {
  id: string;
  full_name: string;
  email: string;
}

export interface Project {
  id: string;
  on_chain_id: number | null;
  project_code: string;
  name: string;
  description: string;
  category: string;
  state: string;
  city: string;
  region_district: string;
  site_address: string;
  currency: ProjectCurrency;
  total_budget: string;
  allocated_budget: string;
  disbursed_amount: string;
  approved_released_amount: string;
  financial_utilization_pct: number;
  physical_progress_pct: number;
  start_date: string;
  expected_end_date: string;
  status: ProjectStatus;
  assigned_officer_id: string | null;
  assigned_officer: ProjectActorSummary | null;
  created_by: string;
  creator: ProjectActorSummary | null;
  milestone_count: number;
  completed_milestone_count: number;
  overdue_milestone_count: number;
  pending_release_count: number;
  latest_tx_hash: string | null;
  created_at: string;
  updated_at: string;
}

/** Both percentages at one moment, for the money and work chart. */
export interface ProgressPoint {
  at: string;
  financial_pct: number;
  physical_pct: number;
}

export interface ProjectListResponse {
  items: Project[];
  total: number;
  page: number;
  page_size: number;
}

export interface ProjectListParams {
  status?: ProjectStatus;
  category?: string;
  region_district?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface CreateProjectPayload {
  project_code?: string | null;
  name: string;
  description: string;
  category: string;
  state: string;
  city: string;
  region_district: string;
  site_address: string;
  currency: ProjectCurrency;
  total_budget: string;
  start_date: string;
  expected_end_date: string;
}

export interface UpdateProjectPayload {
  name?: string;
  description?: string;
  category?: string;
  state?: string;
  city?: string;
  region_district?: string;
  site_address?: string;
  expected_end_date?: string;
}

export interface AllocateBudgetPayload {
  amount: string;
}

export interface AssignOfficerPayload {
  officer_id: string;
}
