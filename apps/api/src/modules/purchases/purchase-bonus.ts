/** The cost of one unit when `bonus` free units came with `quantity` paid ones: the paid cost spread over all of them, whole rupees. */
export const spreadUnitCost = (unitCost: number, quantity: number, bonus: number) =>
  bonus > 0 && quantity > 0 ? Math.round((unitCost * quantity) / (quantity + bonus)) : unitCost;
