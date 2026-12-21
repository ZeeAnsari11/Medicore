'use client';

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000,
            // Keep every visited screen's result (each filter / page) for half an hour: going back to one shows it at once
            // and refreshes it quietly, instead of waiting for the server again.
            gcTime: 30 * 60 * 1000,
            // Data changed by other users or devices shows up without a manual refresh: on returning to the tab,
            // on reconnecting, and every minute while the tab is open and visible.
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            refetchInterval: 60 * 1000,
            refetchIntervalInBackground: false,
          },
        },
      }),
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
