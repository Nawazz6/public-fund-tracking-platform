import { apiClient } from '@/services/api';
import type {
  AuthUser,
  CreateUserPayload,
  UpdateUserPayload,
  UserListParams,
  UserListResponse,
} from '@/types/auth';

export const adminUserService = {
  async list(params: UserListParams = {}): Promise<UserListResponse> {
    const { data } = await apiClient.get<UserListResponse>('/api/v1/admin/users', { params });
    return data;
  },

  async create(payload: CreateUserPayload): Promise<AuthUser> {
    const { data } = await apiClient.post<AuthUser>('/api/v1/admin/users', payload);
    return data;
  },

  async update(userId: string, payload: UpdateUserPayload): Promise<AuthUser> {
    const { data } = await apiClient.patch<AuthUser>(`/api/v1/admin/users/${userId}`, payload);
    return data;
  },

  async setStatus(userId: string, isActive: boolean): Promise<AuthUser> {
    const { data } = await apiClient.patch<AuthUser>(`/api/v1/admin/users/${userId}/status`, {
      is_active: isActive,
    });
    return data;
  },
};
