import { apiClient } from '@/services/api';
import type {
  CreateMilestonePayload,
  Milestone,
  MilestoneListResponse,
  ProgressEntry,
  RecordProgressPayload,
} from '@/types/milestone';

export const milestoneService = {
  async listByProject(projectId: string): Promise<MilestoneListResponse> {
    const { data } = await apiClient.get<MilestoneListResponse>(
      `/api/v1/projects/${projectId}/milestones`,
    );
    return data;
  },

  async get(milestoneId: string): Promise<Milestone> {
    const { data } = await apiClient.get<Milestone>(`/api/v1/milestones/${milestoneId}`);
    return data;
  },

  async create(projectId: string, payload: CreateMilestonePayload): Promise<Milestone> {
    const { data } = await apiClient.post<Milestone>(
      `/api/v1/projects/${projectId}/milestones`,
      payload,
    );
    return data;
  },

  async listProgress(milestoneId: string): Promise<ProgressEntry[]> {
    const { data } = await apiClient.get<ProgressEntry[]>(
      `/api/v1/milestones/${milestoneId}/progress`,
    );
    return data;
  },

  async recordProgress(
    milestoneId: string,
    payload: RecordProgressPayload,
  ): Promise<ProgressEntry> {
    const { data } = await apiClient.post<ProgressEntry>(
      `/api/v1/milestones/${milestoneId}/progress`,
      payload,
    );
    return data;
  },

  async complete(milestoneId: string): Promise<Milestone> {
    const { data } = await apiClient.post<Milestone>(`/api/v1/milestones/${milestoneId}/complete`);
    return data;
  },
};
