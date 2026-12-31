'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';

const PIN_KEY = ['auth', 'pin'];

/** The lock PIN is one per user, kept by the server and shared with the PWA. */
export function usePin() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: PIN_KEY, queryFn: () => apiFetch<{ configured: boolean }>('/auth/pin'), staleTime: 60_000 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: PIN_KEY });
  const save = useMutation({
    mutationFn: (pin: string) => apiFetch('/auth/pin', { method: 'PUT', body: { pin } }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: () => apiFetch('/auth/pin', { method: 'DELETE' }), onSuccess: refresh });
  const verify = (pin: string) => apiFetch<{ ok: true }>('/auth/pin/verify', { method: 'POST', body: { pin } });
  return { configured: status.data?.configured ?? false, isLoading: status.isLoading, save, remove, verify };
}

/** Same rule as the server: 4-12 digits, not one digit repeated. */
export function pinProblem(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return 'Use digits only';
  if (pin.length < 4) return 'Use at least 4 digits';
  if (pin.length > 12) return 'Use at most 12 digits';
  if (/^(\d)\1+$/.test(pin)) return 'Avoid repeating a single digit';
  return null;
}
