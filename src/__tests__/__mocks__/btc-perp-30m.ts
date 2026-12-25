import type { Bar } from '../../market/types.ts';
import rows from './btc-perp-30m.json';

/**
 * The 300 bars that end on the one the author's published chart of the SNR indicator shows last:
 * BTCUSDT perpetual, 30 minutes, 2026-12-20 08:00 UTC, at TradingView's prices.
 */
export const BTC_PERP_30M: Bar[] = rows.map(([time, open, high, low, close, volume]) => ({
  close,
  high,
  low,
  open,
  time,
  volume,
}));
