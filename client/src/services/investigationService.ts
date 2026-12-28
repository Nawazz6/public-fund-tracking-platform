import { apiClient } from '@/services/api';
import type { FlagStatus } from '@/types/aiRisk';
import type {
  EscalationCreatePayload,
  EscalationDetail,
  EscalationListResponse,
  FindingDetail,
  FindingListResponse,
  FindingPayload,
  PreparedFinding,
  SignedFindingPayload,
} from '@/types/investigation';

export const investigationService = {
  async createEscalation(payload: EscalationCreatePayload): Promise<EscalationDetail> {
    const { data } = await apiClient.post<EscalationDetail>('/api/v1/escalations', payload);
    return data;
  },

  async listEscalations(params: {
    page: number;
    status?: FlagStatus;
  }): Promise<EscalationListResponse> {
    const { data } = await apiClient.get<EscalationListResponse>('/api/v1/escalations', {
      params: { ...params, limit: 20 },
    });
    return data;
  },

  async getEscalation(escalationId: string): Promise<EscalationDetail> {
    const { data } = await apiClient.get<EscalationDetail>(
      `/api/v1/escalations/${encodeURIComponent(escalationId)}`,
    );
    return data;
  },

  async startEscalationReview(escalationId: string): Promise<EscalationDetail> {
    const { data } = await apiClient.post<EscalationDetail>(
      `/api/v1/escalations/${encodeURIComponent(escalationId)}/start-review`,
    );
    return data;
  },

  async prepareFinding(payload: FindingPayload): Promise<PreparedFinding> {
    const { data } = await apiClient.post<PreparedFinding>(
      '/api/v1/auditor/findings/prepare',
      payload,
    );
    return data;
  },

  async recordFinding(payload: SignedFindingPayload): Promise<FindingDetail> {
    const { data } = await apiClient.post<FindingDetail>('/api/v1/auditor/findings', payload);
    return data;
  },

  async listFindings(page: number, projectId?: string): Promise<FindingListResponse> {
    const { data } = await apiClient.get<FindingListResponse>('/api/v1/auditor/findings', {
      params: { page, limit: 20, project_id: projectId },
    });
    return data;
  },

  /** Publishes the summary, or replaces the one already published. */
  async publishSummary(findingId: string, summary: string): Promise<FindingDetail> {
    const { data } = await apiClient.patch<FindingDetail>(
      `/api/v1/auditor/findings/${encodeURIComponent(findingId)}/publish-summary`,
      { is_published: true, public_summary: summary },
    );
    return data;
  },

  async withdrawSummary(findingId: string): Promise<FindingDetail> {
    const { data } = await apiClient.patch<FindingDetail>(
      `/api/v1/auditor/findings/${encodeURIComponent(findingId)}/publish-summary`,
      { is_published: false },
    );
    return data;
  },

  async getFinding(findingId: string): Promise<FindingDetail> {
    const { data } = await apiClient.get<FindingDetail>(
      `/api/v1/auditor/findings/${encodeURIComponent(findingId)}`,
    );
    return data;
  },
};
