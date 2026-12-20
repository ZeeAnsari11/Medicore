'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useBranchSelection } from '@/lib/branch-selection';
import { tenantKey } from '@/lib/tenant-query';
import { navSections } from '@/components/layout/nav-config';
import { useAuth } from './use-auth';
import { usePermissions } from './use-permissions';
import { useBranches } from './use-branches';

/**
 * Lists most screens and pickers open with: [permissions any of, path, query key as the screen's hook builds it].
 * Same paths and keys as the hooks, so a screen opened later finds its data already in the cache instead of waiting.
 */
const LISTS: Array<[string[], string, unknown[]]> = [
  [['branches:read', 'sales:create', 'purchases:create'], '/branches', ['branches']],
  [['customers:read', 'sales:create'], '/customers', ['customers', null, null, null]],
  [['products:read', 'sales:create', 'purchases:create'], '/products', ['products', {}]],
  [['vendors:read', 'purchases:create'], '/vendors', ['vendors', null, null, null]],
  [['manufacturers:read'], '/manufacturers', ['manufacturers']],
  [['products:read'], '/categories', ['categories']],
  [['locations:read', 'customers:read'], '/locations/cities', ['locations', 'cities', null]],
  [['locations:read', 'customers:read'], '/locations/territories', ['locations', 'territories', null]],
];

/**
 * Once the user is known: downloads those lists (four at a time) into the query cache and loads the code of every menu
 * page they may open, so the first visit to a menu is as quick as the second.
 */
export function usePrefetchLists() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();
  const branch = useBranchSelection();
  const { hasAny } = usePermissions();
  // The branch the Sales / Purchases pages will list, worked out as they do but read-only (useBranchFilter also writes the
  // selection, which must stay with the pages).
  const { branches } = useBranches();
  const { isAdmin } = usePermissions();
  let branchId: string | null;
  if (!isAdmin) branchId = user?.branchId ?? null;
  else if (branches.length === 1) branchId = branches[0].id;
  else branchId = branch && branches.some((b) => b.id === branch) ? branch : null;
  const tenantId = user?.tenantId ?? null;
  const userId = user?.userId ?? user?.username;

  useEffect(() => {
    if (!tenantId || !userId) return;
    let cancelled = false;
    // The first page of Sales and Purchases as those pages open it: no filters, 10 rows.
    const pageQuery = `page=1&limit=10${branchId ? `&branchId=${branchId}` : ''}`;
    const pages: typeof LISTS = [
      [['sales:read'], `/sales?${pageQuery}`, ['sales', 'page', { branchId, page: 1, limit: 10 }]],
      [['purchases:read'], `/purchases?${pageQuery}`, ['purchases', 'page', { branchId, page: 1, limit: 10 }]],
    ];
    const todo = [...pages, ...LISTS].filter(([anyOf]) => hasAny(...anyOf));
    let next = 0;
    const worker = async () => {
      while (!cancelled && next < todo.length) {
        const [, path, key] = todo[next++];
        // A failure (403, offline) is ignored: the screen asks for itself when opened.
        await queryClient
          .prefetchQuery({ queryKey: tenantKey(tenantId, key, branch), queryFn: () => apiFetch(path), staleTime: 30 * 1000 })
          .catch(() => undefined);
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]).then(() => {
      if (cancelled) return;
      for (const section of navSections) {
        for (const item of section.items) if (!item.requires?.anyOf || hasAny(...item.requires.anyOf)) router.prefetch(item.href);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, userId, branch, branchId]);
}
