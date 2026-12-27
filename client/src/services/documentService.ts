import { apiClient } from '@/services/api';
import type {
  DocumentEntityType,
  DocumentListResponse,
  DocumentRecord,
  DocumentUploadParams,
} from '@/types/document';

export const documentService = {
  async upload(params: DocumentUploadParams): Promise<DocumentRecord> {
    const formData = new FormData();
    formData.append('file', params.file);
    formData.append('entity_type', params.entity_type);
    if (params.project_id) {
      formData.append('project_id', params.project_id);
    }
    if (params.entity_id) {
      formData.append('entity_id', params.entity_id);
    }

    const { data } = await apiClient.post<DocumentRecord>('/api/v1/documents/upload', formData, {
      timeout: 60_000,
    });
    return data;
  },

  async getById(documentId: string): Promise<DocumentRecord> {
    const { data } = await apiClient.get<DocumentRecord>(`/api/v1/documents/${documentId}`);
    return data;
  },

  async listByProject(
    projectId: string,
    entityType?: DocumentEntityType,
  ): Promise<DocumentListResponse> {
    const { data } = await apiClient.get<DocumentListResponse>(
      `/api/v1/projects/${projectId}/documents`,
      {
        params: entityType ? { entity_type: entityType } : undefined,
      },
    );
    return data;
  },

  async fetchLocalFileBlob(documentId: string): Promise<Blob> {
    const { data } = await apiClient.get<Blob>(`/api/v1/documents/${documentId}/file`, {
      responseType: 'blob',
      timeout: 60_000,
    });
    return data;
  },
};
