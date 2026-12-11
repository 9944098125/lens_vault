import type {
  ApiSuccessResponse,
  AuthResponse,
  AuthenticatedUser,
  LoginRequest,
  LogoutResponse,
  SignupRequest,
} from '@lensvault/shared';
import { apiClient } from '@/lib/api-client';

export async function signup(payload: SignupRequest): Promise<AuthenticatedUser> {
  const response = await apiClient.post<ApiSuccessResponse<AuthResponse>>('/auth/signup', payload);
  return response.data.data.user;
}

export async function login(payload: LoginRequest): Promise<AuthenticatedUser> {
  const response = await apiClient.post<ApiSuccessResponse<AuthResponse>>('/auth/login', payload);
  return response.data.data.user;
}

export async function getCurrentUser(): Promise<AuthenticatedUser> {
  const response = await apiClient.get<ApiSuccessResponse<AuthResponse>>('/auth/me');
  return response.data.data.user;
}

export async function refreshSession(): Promise<AuthenticatedUser> {
  const response = await apiClient.post<ApiSuccessResponse<AuthResponse>>('/auth/refresh');
  return response.data.data.user;
}

export async function logout(): Promise<LogoutResponse> {
  const response = await apiClient.post<ApiSuccessResponse<LogoutResponse>>('/auth/logout');
  return response.data.data;
}

export async function logoutAll(): Promise<LogoutResponse> {
  const response = await apiClient.post<ApiSuccessResponse<LogoutResponse>>('/auth/logout-all');
  return response.data.data;
}
