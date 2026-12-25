import { apiClient } from '@/services/api';
import type { AuthUser, LoginPayload, LoginResponse } from '@/types/auth';

export const authService = {
  async login(payload: LoginPayload): Promise<LoginResponse> {
    const { data } = await apiClient.post<LoginResponse>('/api/v1/auth/login', payload);
    return data;
  },

  async me(): Promise<AuthUser> {
    const { data } = await apiClient.get<AuthUser>('/api/v1/auth/me');
    return data;
  },

  async logout(): Promise<void> {
    try {
      await apiClient.post('/api/v1/auth/logout');
    } catch {
      // Logout is stateless; client always clears token locally.
    }
  },
};
