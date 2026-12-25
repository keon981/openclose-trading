const plain = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('zh-TW', {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

const NOTHING = '—';

export const formatNumber = (value: number | null | undefined): string =>
  value === null || value === undefined ? NOTHING : plain.format(value);

export const formatSigned = (value: number | null | undefined): string =>
  value === null || value === undefined ? NOTHING : signed.format(value);

/** The colour of a figure that says up or down: red rises, green falls. */
export const getTone = (value: number | null | undefined): string => {
  if (!value) {
    return '';
  }
  return value > 0 ? 'text-rise' : 'text-fall';
};
