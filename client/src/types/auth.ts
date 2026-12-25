import type { Role } from '@/lib/roles';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  wallet_address: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
  role: Role;
  user: AuthUser;
}

export interface UserListParams {
  role?: Role;
  is_active?: boolean;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface UserListResponse {
  items: AuthUser[];
  total: number;
  page: number;
  page_size: number;
}

export interface CreateUserPayload {
  email: string;
  password: string;
  full_name: string;
  role: Role;
  wallet_address?: string | null;
}

export interface UpdateUserPayload {
  full_name?: string;
  role?: Role;
  wallet_address?: string | null;
  is_active?: boolean;
  password?: string;
}

export interface ValidationIssue {
  field: string;
  message: string;
  type: string;
}

export interface ProblemDetail {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  error_code?: string;
  timestamp?: string;
  details?: {
    errors?: ValidationIssue[];
    [key: string]: unknown;
  };
}
