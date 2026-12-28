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
            // on reconnecting, and through the live-sync stream. No blanket timer: with many users it multiplied
            // into thousands of requests a minute; the few screens that need polling set their own interval.
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
          },
        },
      }),
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
