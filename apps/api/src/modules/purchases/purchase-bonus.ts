import { roundPrice } from '../../common/money/whole-amount';
/** The cost of one unit when `bonus` free units came with `quantity` paid ones: the paid cost spread over all of them, to at most 2 decimals. */
export const spreadUnitCost = (unitCost: number, quantity: number, bonus: number) =>
  bonus > 0 && quantity > 0 ? roundPrice((unitCost * quantity) / (quantity + bonus)) : unitCost;
