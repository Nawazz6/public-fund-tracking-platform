export type BlockchainEventType =
  | 'ProjectCreated'
  | 'BudgetAllocated'
  | 'MilestoneDefined'
  | 'FundReleaseRequested'
  | 'OfficerVerified'
  | 'FundReleaseApproved'
  | 'FundReleaseRejected'
  | 'AIAnomalyRecorded'
  | 'AuditFindingRecorded'
  | 'ProjectCompleted';

export interface AuditTrailEvent {
  id: string;
  event_type: BlockchainEventType | string;
  project_id: string;
  entity_id: string | null;
  tx_hash: string;
  block_number: number;
  block_timestamp: string;
  log_index: number;
  event_data: Record<string, unknown>;
  indexed_at: string;
}

export interface AuditTrailResponse {
  project_id: string;
  project_on_chain_id: number | null;
  project_name: string;
  project_currency?: 'INR' | 'USD';
  items: AuditTrailEvent[];
  total: number;
  page: number;
  page_size: number;
}

export interface AuditTrailParams {
  event_type?: BlockchainEventType | string;
  order?: 'asc' | 'desc';
  page?: number;
  page_size?: number;
}
