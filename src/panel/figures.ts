import { getMetric, type MetricId, type StockMetrics } from '../market/screening.ts';

const plain = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('zh-TW', {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});
const amount = new Intl.NumberFormat('zh-TW', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});
const signedAmount = new Intl.NumberFormat('zh-TW', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

const NOTHING = '—';

export const formatNumber = (value: number | null | undefined): string =>
  value === null || value === undefined ? NOTHING : plain.format(value);

export const formatSigned = (value: number | null | undefined): string =>
  value === null || value === undefined ? NOTHING : signed.format(value);

/** With two decimals always, for columns of money and percentages. */
export const formatAmount = (value: number | null): string =>
  value === null ? NOTHING : amount.format(value);

export const formatSignedAmount = (value: number | null): string =>
  value === null ? NOTHING : signedAmount.format(value);

/** Under a bar: a day goes without its year, a month (`2026-09`) keeps it, as years of them show. */
export const formatBarDate = (date: string): string =>
  (date.length > 7 ? date.slice(5) : date).replace('-', '/');

/** The colour of a figure that says up or down: red rises, green falls. */
export const getTone = (value: number | null | undefined): string => {
  if (!value) {
    return '';
  }
  return value > 0 ? 'text-rise' : 'text-fall';
};

/** Close follows the day's change; other signed figures follow their own value. */
export const getMetricTone = (id: MetricId, metrics: StockMetrics): string | undefined => {
  if (id === 'close') {
    return getTone(metrics.change) || undefined;
  }
  const { choices, isSigned } = getMetric(id);
  return choices || isSigned ? getTone(metrics[id]) || undefined : undefined;
};
