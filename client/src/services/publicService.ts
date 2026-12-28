import { apiClient, extractApiError } from '@/services/api';
import type {
  PublicAuditSummary,
  PublicOverview,
  PublicProjectDetail,
  PublicProjectFilters,
  PublicProjectList,
  PublicTimeline,
} from '@/types/public';
import type { ProgressPoint } from '@/types/project';

const BASE = '/api/v1/public';

function projectPath(projectId: string): string {
  return `${BASE}/projects/${encodeURIComponent(projectId)}`;
}

/** Data for the public website. None of these need a login. */
export const publicService = {
  async overview(): Promise<PublicOverview> {
    const { data } = await apiClient.get<PublicOverview>(`${BASE}/overview`);
    return data;
  },

  async listProjects(filters: PublicProjectFilters): Promise<PublicProjectList> {
    const { data } = await apiClient.get<PublicProjectList>(`${BASE}/projects`, {
      params: { ...filters, limit: 12 },
    });
    return data;
  },

  async getProject(projectId: string): Promise<PublicProjectDetail> {
    try {
      const { data } = await apiClient.get<PublicProjectDetail>(projectPath(projectId));
      return data;
    } catch (error) {
      // A mistyped link is rejected as invalid input, which means nothing to a citizen
      if (extractApiError(error).status === 422) throw new Error('Project not found.');
      throw error;
    }
  },

  async timeline(projectId: string, page: number): Promise<PublicTimeline> {
    const { data } = await apiClient.get<PublicTimeline>(`${projectPath(projectId)}/timeline`, {
      params: { page, limit: 20 },
    });
    return data;
  },

  async progressHistory(projectId: string): Promise<ProgressPoint[]> {
    const { data } = await apiClient.get<{ items: ProgressPoint[] }>(
      `${projectPath(projectId)}/progress-history`,
    );
    return data.items;
  },

  async auditSummaries(projectId: string): Promise<PublicAuditSummary[]> {
    const { data } = await apiClient.get<{ items: PublicAuditSummary[] }>(
      `${projectPath(projectId)}/audit-summary`,
    );
    return data.items;
  },
};
