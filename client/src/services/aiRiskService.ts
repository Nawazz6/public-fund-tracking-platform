import { apiClient } from '@/services/api';
import type { AIFlagDetail, AIFlagListResponse, FlagStatus } from '@/types/aiRisk';

export const FLAGS_PAGE_SIZE = 20;

export const aiRiskService = {
  async listFlags(params: {
    page: number;
    status?: FlagStatus;
    project_id?: string;
    limit?: number;
  }): Promise<AIFlagListResponse> {
    const { data } = await apiClient.get<AIFlagListResponse>('/api/v1/ai-risk/flags', {
      params: { limit: FLAGS_PAGE_SIZE, ...params },
    });
    return data;
  },

  async getFlag(flagId: string): Promise<AIFlagDetail> {
    const { data } = await apiClient.get<AIFlagDetail>(
      `/api/v1/ai-risk/flags/${encodeURIComponent(flagId)}`,
    );
    return data;
  },

  /** Marks the flag and its linked escalations Under Review. */
  async startReview(flagId: string): Promise<AIFlagDetail> {
    const { data } = await apiClient.post<AIFlagDetail>(
      `/api/v1/ai-risk/flags/${encodeURIComponent(flagId)}/start-review`,
    );
    return data;
  },
};
