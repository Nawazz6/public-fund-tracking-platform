import { apiClient } from '@/services/api';
import type { AIFlagDetail, AIFlagListResponse, FlagStatus } from '@/types/aiRisk';

export const FLAGS_PAGE_SIZE = 20;

export const aiRiskService = {
  async listFlags(params: { page: number; status?: FlagStatus }): Promise<AIFlagListResponse> {
    const { data } = await apiClient.get<AIFlagListResponse>('/api/v1/ai-risk/flags', {
      params: { ...params, limit: FLAGS_PAGE_SIZE },
    });
    return data;
  },

  async getFlag(flagId: string): Promise<AIFlagDetail> {
    const { data } = await apiClient.get<AIFlagDetail>(
      `/api/v1/ai-risk/flags/${encodeURIComponent(flagId)}`,
    );
    return data;
  },
};
