// Turns the model's 3 month outlook into prices and actions. Pure functions.
export const SELL_FEE = 0.13; // assumed cost of selling, as a share of the sale price
export const SAVINGS_3M = 0.045 / 4; // what the money would earn elsewhere over 3 months

// The most worth paying (delivered) so that selling at the expected price in 3 months, after fees, still beats savings.
// `market` is today's market price and `mid` the expected log change.
export const buyBelow = (market: number, mid: number, fee = SELL_FEE): number =>
  Math.round(((market * Math.exp(mid) * (1 - fee)) / (1 + SAVINGS_3M)) * 100) / 100;

// For something already owned: the selling fee is paid whenever it is sold, so it does not affect the timing.
export const shouldSell = (mid: number, tone: string): boolean => tone === "down" && Math.exp(mid) - 1 < SAVINGS_3M;
