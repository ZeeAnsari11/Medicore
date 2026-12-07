import { roundWhole } from '../../common/money/whole-amount';


/** Proceeds less cost: positive is a gain, negative a loss. */
export const disposalGainLoss = (cost: number, proceeds: number): number => roundWhole(proceeds - cost);
