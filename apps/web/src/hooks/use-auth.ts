'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, AuthMeResponse, LoginRequest } from '@medicore/shared-types';
import { apiFetch, getStoredToken, setStoredToken } from '@/lib/api-client';
import { resetClientState } from '@/lib/session-reset';

export const AUTH_QUERY_KEY = ['auth', 'me'];

async function fetchCurrentUser(): Promise<AuthMeResponse | null> {
  if (!getStoredToken()) return null;
  try {
    return await apiFetch<AuthMeResponse>('/auth/me');
  } catch {
    setStoredToken(null);
    return null;
  }
}

export function useAuth() {
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: fetchCurrentUser,
    // Short: backend checks permissions per request; this keeps the UI close behind admin changes.
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const loginMutation = useMutation({
    mutationFn: (input: LoginRequest) => apiFetch<AuthResponse>('/auth/login', {
      method: 'POST',
      body: input,
      auth: false,
    }),
    onSuccess: async (data) => {
      // A new identity must never see the previous one's cached data or stored state.
      resetClientState(queryClient);
      setStoredToken(data.accessToken);
      // The login response has no permissions (only /auth/me does), so the menu would be empty until a refresh: load the
      // full profile before the app opens.
      const me = await apiFetch<AuthMeResponse>('/auth/me').catch(() => null);
      queryClient.setQueryData(AUTH_QUERY_KEY, me ?? data.user);
    },
  });

  const logout = () => {
    resetClientState(queryClient);
    queryClient.setQueryData(AUTH_QUERY_KEY, null);
  };

  return {
    user: meQuery.data ?? null,
    isLoading: meQuery.isLoading,
    login: loginMutation.mutateAsync,
    isLoggingIn: loginMutation.isPending,
    loginError: loginMutation.error,
    logout,
  };
}
