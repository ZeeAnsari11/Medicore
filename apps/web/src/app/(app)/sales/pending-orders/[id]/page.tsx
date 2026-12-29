'use client';

import { useEffect } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from '@medicore/ui';
import { SaleStatus } from '@medicore/shared-types';
import { useDropPendingOrder, useSale } from '@/hooks/use-sales';
import { SaleFormPage } from '../../components/sale-form-page';

/** Edit an order that is still waiting in Process Orders. One that was processed meanwhile goes back to the list. */
export default function EditPendingOrderPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const branchId = useSearchParams().get('branchId');
  const { sale, isLoading } = useSale(id, branchId);

  const dropPendingOrder = useDropPendingOrder();

  const processed = !!sale && sale.status !== SaleStatus.PENDING;
  useEffect(() => {
    if (processed) {
      toast.error('This order was already processed and can no longer be edited');
      dropPendingOrder(sale.id);
      router.replace('/sales/pending-orders');
    }
  }, [processed, router, dropPendingOrder, sale]);

  if (isLoading || !sale || processed) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
      </div>
    );
  }
  return <SaleFormPage key={`${sale.id}-${sale.updatedAt}`} editSale={sale} />;
}
