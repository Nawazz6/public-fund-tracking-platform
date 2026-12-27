import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { ProblemDetail } from '@/types/auth';

export const AUTH_TOKEN_STORAGE_KEY = 'pft-access-token';

type SessionInvalidHandler = (reason: string) => void;
let sessionInvalidHandler: SessionInvalidHandler | null = null;

export function registerSessionInvalidHandler(handler: SessionInvalidHandler | null): void {
  sessionInvalidHandler = handler;
}

export function getStoredToken(): string | null {
  try {
    // Clear any legacy localStorage token from earlier builds.
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    return sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage failures in restricted browsing contexts.
  }
}

export function clearStoredToken(): void {
  try {
    sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000',
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15_000,
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getStoredToken();
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    config.headers.delete('Content-Type');
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ProblemDetail>) => {
    const status = error.response?.status;
    const problem = error.response?.data;
    const requestUrl = error.config?.url ?? '';
    const isLoginEndpoint = requestUrl.includes('/auth/login');

    if (!isLoginEndpoint && status === 401) {
      clearStoredToken();
      sessionInvalidHandler?.(
        problem?.detail || 'Your session has expired. Please sign in again.',
      );
    } else if (!isLoginEndpoint && status === 403 && problem?.error_code === 'ACCOUNT_DEACTIVATED') {
      clearStoredToken();
      sessionInvalidHandler?.(
        problem.detail || 'Your account has been deactivated. Contact the Platform Admin.',
      );
    }

    return Promise.reject(error);
  },
);

export interface ParsedApiError {
  message: string;
  errorCode?: string;
  status?: number;
  fieldErrors: Record<string, string>;
}

export function extractApiError(error: unknown, fallback = 'Something went wrong. Please try again.'): ParsedApiError {
  if (axios.isAxiosError<ProblemDetail>(error)) {
    const status = error.response?.status;
    const problem = error.response?.data;
    const fieldErrors: Record<string, string> = {};

    const issues = problem?.details?.errors;
    if (Array.isArray(issues)) {
      for (const issue of issues) {
        const cleanField = issue.field.replace(/^body\./, '');
        if (cleanField) {
          fieldErrors[cleanField] = issue.message;
        }
      }
    }

    if (problem?.detail) {
      return {
        message: problem.detail,
        errorCode: problem.error_code,
        status,
        fieldErrors,
      };
    }

    if (!error.response) {
      return {
        message: 'Unable to reach the Server. Check that the API is running and try again.',
        fieldErrors,
      };
    }

    return {
      message: error.message || fallback,
      status,
      fieldErrors,
    };
  }

  if (error instanceof Error && error.message) {
    return { message: error.message, fieldErrors: {} };
  }

  return { message: fallback, fieldErrors: {} };
}
