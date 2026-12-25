interface PriceColumns {
  close: readonly number[];
  high: readonly number[];
  low: readonly number[];
}

interface KdPeriods {
  dSmoothing: number;
  kSmoothing: number;
  period: number;
}

const NEUTRAL = 50;

/**
 * KD the way Taiwan's charts draw it: RSV over `period` bars, smoothed twice by moving 1/3 of the
 * way (with a smoothing of 3), both lines starting at 50.
 */
export const calculateKd = (
  { close, high, low }: PriceColumns,
  { dSmoothing, kSmoothing, period }: KdPeriods,
): { d: (number | undefined)[]; k: (number | undefined)[] } => {
  const lines: { d: (number | undefined)[]; k: (number | undefined)[] } = { d: [], k: [] };
  let k = NEUTRAL;
  let d = NEUTRAL;
  close.forEach((price, index) => {
    if (index < period - 1) {
      lines.k.push(undefined);
      lines.d.push(undefined);
      return;
    }
    const highest = Math.max(...high.slice(index - period + 1, index + 1));
    const lowest = Math.min(...low.slice(index - period + 1, index + 1));
    const rsv = highest === lowest ? NEUTRAL : ((price - lowest) / (highest - lowest)) * 100;
    k += (rsv - k) / kSmoothing;
    d += (k - d) / dSmoothing;
    lines.k.push(k);
    lines.d.push(d);
  });
  return lines;
};
