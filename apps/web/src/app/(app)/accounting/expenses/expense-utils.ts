import { PaymentMethod } from '@medicore/shared-types';
import { moneyAmount } from '@/lib/whole-amount';

/** 1,235 */
export const formatAmount = (n: number) => moneyAmount(n);

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  [PaymentMethod.CASH]: 'Cash',
  [PaymentMethod.CARD]: 'Card',
  [PaymentMethod.BANK_TRANSFER]: 'Bank transfer',
  [PaymentMethod.CREDIT]: 'Credit',
};
