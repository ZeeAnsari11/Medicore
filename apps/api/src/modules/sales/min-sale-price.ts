import { dealerPriceFromCp } from '@medicore/shared-types';
import { roundPrice } from '../../common/money/whole-amount';

/**
 * The lowest unit price (after discount) a line may be sold at: the dealer price (CP + 6%) for an order booker, and the
 * cost price for an admin, who can lower a confirmed order's price down to CP but no further.
 */
export const minSalePrice = (cp: number, isAdmin: boolean): number => (isAdmin ? roundPrice(cp) : dealerPriceFromCp(cp));

/** The error for a line priced under its minimum. An order booker is told the dealer price (their limit); an admin's minimum, CP, is not named. */
export const belowMinPriceMessage = (productName: string, netPrice: number, floor: number, isAdmin: boolean): string =>
  isAdmin
    ? `Price for ${productName} is below the minimum allowed price (after discount, got ${netPrice})`
    : `Price for ${productName} is below the dealer price ${floor} (after discount, got ${netPrice})`;
