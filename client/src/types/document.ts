import type { ProjectActorSummary } from '@/types/project';

export type DocumentEntityType = 'FUND_RELEASE_EVIDENCE' | 'OFFICER_REPORT' | 'AUDIT_REPORT';

export type DocumentStorageMode = 'pinata' | 'local';

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

export const ALLOWED_DOCUMENT_ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';

export const MAX_DOCUMENT_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export const IPFS_PRIVACY_NOTICE = 'Evidence is publicly accessible via IPFS.';

export const DOCUMENT_ENTITY_LABELS: Record<DocumentEntityType, string> = {
  FUND_RELEASE_EVIDENCE: 'Fund release evidence',
  OFFICER_REPORT: 'Officer inspection report',
  AUDIT_REPORT: 'Audit report',
};

export interface DocumentRecord {
  id: string;
  project_id: string | null;
  entity_type: DocumentEntityType;
  entity_id: string;
  file_name: string;
  file_size_bytes: number;
  mime_type: string;
  ipfs_cid: string;
  storage_mode: DocumentStorageMode;
  gateway_url: string;
  fallback_gateway_url: string;
  privacy_notice: string;
  uploaded_by: string;
  uploader: ProjectActorSummary | null;
  created_at: string;
}

export interface DocumentListResponse {
  project_id: string;
  privacy_notice: string;
  items: DocumentRecord[];
  total: number;
}

export interface DocumentUploadParams {
  file: File;
  entity_type: DocumentEntityType;
  project_id?: string | null;
  entity_id?: string | null;
}
