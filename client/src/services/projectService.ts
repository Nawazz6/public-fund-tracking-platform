import { apiClient } from '@/services/api';
import type {
  AllocateBudgetPayload,
  AssignOfficerPayload,
  CreateProjectPayload,
  OfficerOption,
  ProgressPoint,
  Project,
  ProjectListParams,
  ProjectListResponse,
  UpdateProjectPayload,
} from '@/types/project';

export const projectService = {
  async list(params: ProjectListParams = {}): Promise<ProjectListResponse> {
    const { data } = await apiClient.get<ProjectListResponse>('/api/v1/projects', { params });
    return data;
  },

  async get(projectId: string): Promise<Project> {
    const { data } = await apiClient.get<Project>(`/api/v1/projects/${projectId}`);
    return data;
  },

  async progressHistory(projectId: string): Promise<ProgressPoint[]> {
    const { data } = await apiClient.get<{ items: ProgressPoint[] }>(
      `/api/v1/projects/${projectId}/progress-history`,
    );
    return data.items;
  },

  async listOfficers(): Promise<OfficerOption[]> {
    const { data } = await apiClient.get<OfficerOption[]>('/api/v1/projects/officers');
    return data;
  },

  async create(payload: CreateProjectPayload): Promise<Project> {
    const { data } = await apiClient.post<Project>('/api/v1/projects', payload);
    return data;
  },

  async update(projectId: string, payload: UpdateProjectPayload): Promise<Project> {
    const { data } = await apiClient.patch<Project>(`/api/v1/projects/${projectId}`, payload);
    return data;
  },

  async allocateBudget(projectId: string, payload: AllocateBudgetPayload): Promise<Project> {
    const { data } = await apiClient.post<Project>(`/api/v1/projects/${projectId}/budget`, payload);
    return data;
  },

  async assignOfficer(projectId: string, payload: AssignOfficerPayload): Promise<Project> {
    const { data } = await apiClient.patch<Project>(
      `/api/v1/projects/${projectId}/assign-officer`,
      payload,
    );
    return data;
  },

  async complete(projectId: string): Promise<Project> {
    const { data } = await apiClient.post<Project>(`/api/v1/projects/${projectId}/complete`);
    return data;
  },
};
