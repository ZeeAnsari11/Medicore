'use client';

import { useCallback } from 'react';
import { keepPreviousData, useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  Sale,
  PaginatedSales,
  SalePaymentRow,
  CreateSaleRequest,
  CustomerAdvanceResponse,
  UpdateSaleRequest,
  UpdateSalePaymentRequest,
  OrderBookerOption,
  ReassignOrderBookerRequest,
  PendingOrderBookerSummary,
  PendingOrderCount,
  PendingOrderRow,
  ProcessOrdersRequest,
  ProcessOrdersResult,
  UpdateOrderPricesRequest,
} from '@medicore/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { toast } from '@medicore/ui';
import type { LastPrice } from '@/components/last-price-hint';
import { tenantKey, usePrefetchNextPage, useTenantId, useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

export const SALES_QUERY_KEY = ['sales'];

async function fetchSales(
  branchId: string | null,
  customerId?: string,
  startDate?: string,
  endDate?: string,
): Promise<Sale[]> {
  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  if (customerId) params.set('customerId', customerId);
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const query = params.toString();
  return apiFetch<Sale[]>(`/sales${query ? `?${query}` : ''}`);
}

export interface SaleListParams {
  branchId: string | null;
  customerId?: string;
  orderBookerId?: string;
  paymentStatus?: string;
  returnStatus?: string;
  /** 'true': only invoices that have remarks; 'false': only those without. */
  hasRemarks?: string;
  hasAdvance?: string;
  /** 'true': only invoices that contain delivery challan (DC) products. */
  hasChallan?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  page: number;
  limit: number;
}

function salesFilterParams(p: SaleListParams, params: URLSearchParams): URLSearchParams {
  if (p.branchId) params.set('branchId', p.branchId);
  if (p.customerId) params.set('customerId', p.customerId);
  if (p.orderBookerId) params.set('orderBookerId', p.orderBookerId);
  if (p.paymentStatus) params.set('paymentStatus', p.paymentStatus);
  if (p.returnStatus) params.set('returnStatus', p.returnStatus);
  if (p.hasRemarks) params.set('hasRemarks', p.hasRemarks);
  if (p.hasAdvance) params.set('hasAdvance', p.hasAdvance);
  if (p.hasChallan) params.set('hasChallan', p.hasChallan);
  if (p.startDate) params.set('startDate', p.startDate);
  if (p.endDate) params.set('endDate', p.endDate);
  if (p.search) params.set('search', p.search);
  return params;
}

async function fetchSalesPage(p: SaleListParams): Promise<PaginatedSales> {
  const params = salesFilterParams(p, new URLSearchParams({ page: String(p.page), limit: String(p.limit) }));
  return apiFetch<PaginatedSales>(`/sales?${params}`);
}

/** PDF of every sale matching the filters (paging is ignored), with only the given columns (absent: all). */
export const salesReportPath = (p: SaleListParams, columns?: string[]) => {
  const params = salesFilterParams(p, new URLSearchParams());
  if (columns) params.set('columns', columns.join(','));
  return `/sales/report/pdf?${params}`;
};

/** Server-side filtered and paginated list for the Sales page. */
export function useSalesPage(params: SaleListParams) {
  const query = useTenantQuery({
    queryKey: [...SALES_QUERY_KEY, 'page', params],
    queryFn: () => fetchSalesPage(params),
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
  });
  usePrefetchNextPage(
    query.data,
    params.page,
    params.limit,
    (page) => [...SALES_QUERY_KEY, 'page', { ...params, page }],
    (page) => fetchSalesPage({ ...params, page }),
  );
  return {
    sales: query.data?.items ?? [],
    total: query.data?.total ?? 0,
    summary: query.data?.summary,
    isLoading: query.isLoading,
    error: query.error,
  };
}

async function fetchSale(id: string, branchId: string | null): Promise<Sale> {
  const query = branchId ? `?branchId=${branchId}` : '';
  return apiFetch<Sale>(`/sales/${id}${query}`);
}

async function fetchSalePayments(id: string, branchId: string | null): Promise<SalePaymentRow[]> {
  const query = branchId ? `?branchId=${branchId}` : '';
  return apiFetch<SalePaymentRow[]>(`/sales/${id}/payments${query}`);
}

async function createSale(dto: CreateSaleRequest): Promise<Sale> {
  return apiFetch<Sale>('/sales', { method: 'POST', body: dto });
}

async function updatePayment(id: string, branchId: string | null, dto: UpdateSalePaymentRequest): Promise<Sale> {
  const query = branchId ? `?branchId=${branchId}` : '';
  return apiFetch<Sale>(`/sales/${id}/payment${query}`, { method: 'PATCH', body: dto });
}

async function updateSale(id: string, branchId: string | null, dto: UpdateSaleRequest): Promise<Sale> {
  const query = branchId ? `?branchId=${branchId}` : '';
  return apiFetch<Sale>(`/sales/${id}${query}`, { method: 'PATCH', body: dto });
}

async function cancelSale(id: string, branchId: string | null): Promise<void> {
  const query = branchId ? `?branchId=${branchId}` : '';
  await apiFetch(`/sales/${id}${query}`, { method: 'DELETE' });
}

export function useLastSalePrices(customerId: string | null, productIds: string[], branchId: string | null) {
  const ids = [...new Set(productIds.filter(Boolean))].sort();
  const query = useTenantQuery({
    queryKey: [...SALES_QUERY_KEY, 'last-price', branchId, customerId, ids],
    queryFn: () => {
      const params = new URLSearchParams({ customerId: customerId!, productIds: ids.join(',') });
      if (branchId) params.set('branchId', branchId);
      return apiFetch<LastPrice[]>(`/sales/last-price?${params}`);
    },
    enabled: !!customerId && ids.length > 0,
    staleTime: 30 * 1000,
  });
  return new Map((query.data ?? []).map((r) => [r.productId, r]));
}

export function useSales(branchId: string | null, customerId?: string, startDate?: string, endDate?: string) {
  const queryClient = useTenantQueryClient();

  const listQuery = useTenantQuery({
    queryKey: [...SALES_QUERY_KEY, branchId, customerId, startDate, endDate],
    queryFn: () => fetchSales(branchId, customerId, startDate, endDate),
    staleTime: 30 * 1000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: SALES_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: ['inventory'] });
    queryClient.invalidateQueries({ queryKey: ['accounting'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['reports'] });
    queryClient.invalidateQueries({ queryKey: ['customers'] });
  };

  const createMutation = useMutation({
    mutationFn: createSale,
    onSuccess: (data) => {
      invalidate();
      toast.success(
        data.invoiceNumber
          ? `Invoice ${data.invoiceNumber} created`
          : `Order ${data.orderNumber} placed. It is waiting in Process Orders; open it from Pending Orders to change it.`,
      );
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to create sale'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateSaleRequest }) => updateSale(id, branchId, dto),
    onSuccess: (data) => {
      invalidate();
      toast.success(`Invoice ${data.invoiceNumber} updated`);
    },
    onError: (error) => {
      // 409 = a payment or return landed meanwhile: refresh so the invoice shows as locked.
      if (error instanceof ApiError && error.status === 409) invalidate();
      toast.error(error instanceof ApiError ? error.message : 'Failed to update sale');
    },
  });

  const updatePaymentMutation = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateSalePaymentRequest }) => updatePayment(id, branchId, dto),
    onSuccess: () => {
      invalidate();
      toast.success('Payment recorded');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to update payment'),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => cancelSale(id, branchId),
    onSuccess: () => {
      invalidate();
      toast.success('Sale cancelled and stock restored');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to cancel sale'),
  });

  return {
    sales: listQuery.data ?? [],
    isLoading: listQuery.isLoading,
    error: listQuery.error,
    create: createMutation.mutateAsync,
    isCreating: createMutation.isPending,
    createError: createMutation.error,
    update: (id: string, dto: UpdateSaleRequest) => updateMutation.mutateAsync({ id, dto }),
    isUpdating: updateMutation.isPending,
    updateError: updateMutation.error,
    updatePayment: (id: string, dto: UpdateSalePaymentRequest) => updatePaymentMutation.mutateAsync({ id, dto }),
    isUpdatingPayment: updatePaymentMutation.isPending,
    cancel: cancelMutation.mutateAsync,
    isCancelling: cancelMutation.isPending,
  };
}

/** Live copy of one sale, so the detail dialog reflects a payment right after it is recorded. */
export function useSale(id: string | null, branchId: string | null) {
  const query = useTenantQuery({
    queryKey: [...SALES_QUERY_KEY, 'detail', id, branchId],
    queryFn: () => fetchSale(id!, branchId),
    enabled: !!id,
  });

  return { sale: query.data, isLoading: query.isLoading };
}

/** Payment history for one sale. Lives under the ['sales'] key so recording a payment refreshes it. */
export function useSalePayments(id: string | null, branchId: string | null) {
  const query = useTenantQuery({
    queryKey: [...SALES_QUERY_KEY, 'payments', id, branchId],
    queryFn: () => fetchSalePayments(id!, branchId),
    enabled: !!id,
  });

  return { payments: query.data ?? [], isLoading: query.isLoading };
}

/**
 * Order Bookers by name for the Sales filter and the New Sale select. An Order Booker without view-all
 * gets only themselves back, so the same hook serves every role.
 */
export function useOrderBookers(branchId: string | null, enabled = true) {
  const query = useTenantQuery({
    queryKey: [...SALES_QUERY_KEY, 'order-bookers', branchId],
    queryFn: () => apiFetch<OrderBookerOption[]>(`/sales/order-bookers${branchId ? `?branchId=${branchId}` : ''}`),
    enabled,
    staleTime: 60 * 1000,
  });
  return { orderBookers: query.data ?? [], isLoading: query.isLoading };
}

/** The customer's unspent advance, offered on a new invoice. Always refetched: a return or payment changes it. */
export function useCustomerAdvance(branchId: string | null, customerId: string | undefined) {
  const query = useTenantQuery({
    queryKey: [...SALES_QUERY_KEY, 'customer-advance', branchId, customerId],
    queryFn: () =>
      apiFetch<CustomerAdvanceResponse>(
        `/sales/customer-advance/${customerId}${branchId ? `?branchId=${branchId}` : ''}`,
      ),
    enabled: !!customerId && !!branchId,
    staleTime: 0,
  });
  return { advanceBalance: query.data?.advanceBalance ?? 0, canApply: query.data?.canApply ?? false };
}

/** Admin-only: hand a sale to another Order Booker. */
const PENDING_ORDERS_KEY = [...SALES_QUERY_KEY, 'pending-orders'];

/** Orders still waiting to be processed, on any day: the Process Orders menu badge. Polled, and refetched on live sales events. */
export function usePendingOrderCount(enabled: boolean) {
  const query = useTenantQuery({
    queryKey: [...PENDING_ORDERS_KEY, 'count'],
    queryFn: () => apiFetch<PendingOrderCount>('/sales/orders/count'),
    enabled,
    refetchInterval: 30_000,
  });
  return query.data?.count ?? 0;
}

/** Each Order Booker with pending orders on `date` (yyyy-mm-dd). */
export function usePendingOrderSummary(date: string, branchId: string | null) {
  const query = useTenantQuery({
    queryKey: [...PENDING_ORDERS_KEY, 'summary', date, branchId],
    queryFn: () => {
      const params = new URLSearchParams({ date });
      if (branchId) params.set('branchId', branchId);
      return apiFetch<PendingOrderBookerSummary[]>(`/sales/orders/summary?${params}`);
    },
    // New orders from the Order Bookers show up without a refresh.
    staleTime: 0,
    refetchInterval: 20_000,
  });
  return { bookers: query.data ?? [], isLoading: query.isLoading, error: query.error };
}

/** One Order Booker's pending orders on `date`. */
export function usePendingOrders(date: string, orderBookerId: string, branchId: string | null) {
  const query = useTenantQuery({
    queryKey: [...PENDING_ORDERS_KEY, 'list', date, orderBookerId, branchId],
    queryFn: () => {
      const params = new URLSearchParams({ date, orderBookerId });
      if (branchId) params.set('branchId', branchId);
      return apiFetch<PendingOrderRow[]>(`/sales/orders?${params}`);
    },
    enabled: !!orderBookerId,
    staleTime: 0,
    refetchInterval: 20_000,
  });
  return { orders: query.data ?? [], isLoading: query.isLoading, error: query.error };
}

/** Every pending order of one Order Booker with its lines, fetched only while `enabled` (the preview is open). */
export function usePendingOrdersPreview(
  date: string,
  orderBookerId: string,
  branchId: string | null,
  enabled: boolean,
) {
  const query = useTenantQuery({
    queryKey: [...PENDING_ORDERS_KEY, 'preview', date, orderBookerId, branchId],
    queryFn: () => {
      const params = new URLSearchParams({ date, orderBookerId });
      if (branchId) params.set('branchId', branchId);
      return apiFetch<Sale[]>(`/sales/orders/preview?${params}`);
    },
    enabled: enabled && !!orderBookerId,
  });
  return { sales: query.data ?? [], isLoading: query.isLoading, error: query.error };
}

/** The caller's own orders still waiting in Process Orders (any day): the Order Booker's Pending Orders menu. */
export function useMyPendingOrders(branchId: string | null) {
  const query = useTenantQuery({
    queryKey: [...PENDING_ORDERS_KEY, 'mine', branchId],
    queryFn: () => apiFetch<PendingOrderRow[]>(`/sales/orders/mine${branchId ? `?branchId=${branchId}` : ''}`),
    refetchInterval: 30_000,
  });
  return { orders: query.data ?? [], isLoading: query.isLoading, error: query.error };
}

/** An order found already processed leaves every cached Pending Orders / Process Orders list at once, then the lists refetch. */
export function useDropPendingOrder() {
  const queryClient = useTenantQueryClient();
  const rawClient = useQueryClient();
  const tenantId = useTenantId();
  return useCallback((saleId: string) => {
    const base = tenantKey(tenantId, PENDING_ORDERS_KEY);
    for (const [key, rows] of rawClient.getQueriesData<PendingOrderRow[]>({ queryKey: base })) {
      if (!Array.isArray(rows)) continue;
      rawClient.setQueryData(key, rows.filter((r) => r.id !== saleId));
    }
    queryClient.invalidateQueries({ queryKey: PENDING_ORDERS_KEY });
  }, [queryClient, rawClient, tenantId]);
}

/** Save the lines of a pending order; Process Orders then shows the order as edited. */
export function useUpdatePendingOrder(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateSaleRequest }) =>
      apiFetch<Sale>(`/sales/orders/${id}${branchId ? `?branchId=${branchId}` : ''}`, { method: 'PATCH', body: dto }),
    onSuccess: (data) => toast.success(`Order ${data.orderNumber} updated`),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to update order'),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: SALES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
  });
  return { updateOrder: mutation.mutateAsync, isUpdatingOrder: mutation.isPending, updateOrderError: mutation.error };
}

/** Confirm or reject a selection of pending orders in one request. */
/** Change the unit prices of a pending order before it is confirmed (so the advance applies to the new total). */
export function useUpdateOrderPrices(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, lines }: { id: string; lines: UpdateOrderPricesRequest['lines'] }) =>
      apiFetch<Sale>(`/sales/orders/${id}/prices`, {
        method: 'PATCH',
        body: { lines, ...(branchId ? { branchId } : {}) } satisfies UpdateOrderPricesRequest,
      }),
    onSuccess: () => toast.success('Prices updated'),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to update prices'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SALES_QUERY_KEY }),
  });
  return { updatePrices: mutation.mutateAsync, isUpdating: mutation.isPending };
}

/** Lower an out-of-stock line's quantity to what the stock can cover (admin); the line then takes its stock and stops being red. */
export function useFixOrderQuantity(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, index, quantity }: { id: string; index: number; quantity: number }) =>
      apiFetch<Sale>(`/sales/orders/${id}/fix-quantity`, { method: 'POST', body: { index, quantity, ...(branchId ? { branchId } : {}) } }),
    onSuccess: () => toast.success('Quantity updated'),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to update quantity'),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: SALES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
  });
  return { fixQuantity: mutation.mutateAsync, isFixing: mutation.isPending };
}

/** Delete chosen lines (by position) from a pending order, e.g. the out-of-stock ones; the server re-totals what is left. */
export function useRemoveOrderItems(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, indexes }: { id: string; indexes: number[] }) =>
      apiFetch<Sale>(`/sales/orders/${id}/remove-items`, { method: 'POST', body: { indexes, ...(branchId ? { branchId } : {}) } }),
    onSuccess: () => toast.success('Items deleted'),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to delete items'),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: SALES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
  });
  return { removeItems: mutation.mutateAsync, isRemoving: mutation.isPending };
}

export function useProcessOrders(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  const rawClient = useQueryClient();
  const tenantId = useTenantId();
  const run = (action: 'confirm' | 'reject') => (saleIds: string[], noAdvanceSaleIds?: string[]) =>
    apiFetch<ProcessOrdersResult>(`/sales/orders/${action}`, {
      method: 'POST',
      body: {
        saleIds,
        ...(branchId ? { branchId } : {}),
        ...(action === 'confirm' && noAdvanceSaleIds?.length ? { noAdvanceSaleIds } : {}),
      } satisfies ProcessOrdersRequest,
    });

  /** The processed orders leave every cached Process Orders list, and each booker's count drops with them, before the refetch lands. */
  const removeFromPending = (saleIds: string[]) => {
    const gone = new Set(saleIds);
    const base = tenantKey(tenantId, PENDING_ORDERS_KEY);
    const removed = new Map<string, number>(); // `${date}|${orderBookerId}` -> how many left that list
    for (const [key, rows] of rawClient.getQueriesData<PendingOrderRow[]>({ queryKey: [...base, 'list'] })) {
      if (!rows) continue;
      const left = rows.filter((r) => !gone.has(r.id));
      if (left.length === rows.length) continue;
      const [date, bookerId] = key.slice(base.length + 1);
      removed.set(`${date}|${bookerId}`, rows.length - left.length);
      rawClient.setQueryData(key, left);
    }
    for (const [key, rows] of rawClient.getQueriesData<PendingOrderBookerSummary[]>({ queryKey: [...base, 'summary'] })) {
      if (!rows) continue;
      const date = key[base.length + 1];
      rawClient.setQueryData(
        key,
        rows
          .map((b) => ({ ...b, count: b.count - (removed.get(`${date}|${b.orderBookerId}`) ?? 0) }))
          .filter((b) => b.count > 0),
      );
    }
  };

  const onSettled = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory'] });
    queryClient.invalidateQueries({ queryKey: ['accounting'] });
    queryClient.invalidateQueries({ queryKey: ['reports'] });
    queryClient.invalidateQueries({ queryKey: ['customers'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    // Returned so the confirm dialog stays up until the lists on screen are the server's current answer.
    return queryClient.invalidateQueries({ queryKey: SALES_QUERY_KEY });
  };
  const confirm = useMutation({
    mutationFn: ({ saleIds, noAdvanceSaleIds }: { saleIds: string[]; noAdvanceSaleIds?: string[] }) =>
      run('confirm')(saleIds, noAdvanceSaleIds),
    onSuccess: (r, { saleIds }) => {
      removeFromPending(saleIds);
      toast.success(`${r.processed} ${r.processed === 1 ? 'order' : 'orders'} confirmed`);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to confirm orders'),
    onSettled,
  });
  const reject = useMutation({
    mutationFn: (saleIds: string[]) => run('reject')(saleIds),
    onSuccess: (r, saleIds) => {
      removeFromPending(saleIds);
      toast.success(`${r.processed} ${r.processed === 1 ? 'order' : 'orders'} rejected`);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to reject orders'),
    onSettled,
  });
  return {
    confirmOrders: confirm.mutateAsync,
    rejectOrders: reject.mutateAsync,
    isProcessing: confirm.isPending || reject.isPending,
  };
}

export function useReassignOrderBooker(branchId: string | null) {
  const queryClient = useTenantQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: ReassignOrderBookerRequest }) =>
      apiFetch<Sale>(`/sales/${id}/order-booker${branchId ? `?branchId=${branchId}` : ''}`, { method: 'PATCH', body: dto }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: SALES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['accounting'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      toast.success(`Invoice ${data.invoiceNumber} now belongs to ${data.orderBookerName}`);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to reassign Order Booker'),
  });
  return { reassign: mutation.mutateAsync, isReassigning: mutation.isPending };
}
