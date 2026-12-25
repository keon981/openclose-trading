import type { ChartMark } from '@tradecanvas/chart';
import type { DividendEvent, EarningsEvent, MarketEvent, SplitEvent } from '../market/events.ts';
import type { Instrument } from '../market/types.ts';

type Described = Pick<Instrument, 'currency' | 'market' | 'timeZone'>;

const CURRENCY_NAMES: Partial<Record<string, string>> = { TWD: '元', USD: '美元' };

const amount = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat('zh-TW', {
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
  style: 'percent',
});

const formatDay = (time: number, timeZone: string): string =>
  new Intl.DateTimeFormat('zh-TW', { day: 'numeric', month: 'numeric', timeZone }).format(time);

const nameDividend = ({ cash, stock }: DividendEvent): string => {
  if (stock === 0) {
    return '除息';
  }
  return cash ? '除權息' : '除權';
};

const describePayout = ({ cash, stock }: DividendEvent, currency: string): string[] => [
  ...(cash ? [`現金股利 ${amount.format(cash)} ${CURRENCY_NAMES[currency] ?? currency}`] : []),
  ...(stock > 0 ? [`每千股配 ${amount.format(stock * 1000)} 股`] : []),
];

const describeDividend = (event: DividendEvent, { currency }: Described): string =>
  [
    ...describePayout(event, currency),
    ...(event.paidOn ? [`${event.paidOn.replaceAll('-', '/')} 發放`] : []),
  ].join('，');

const describeEarnings = ({ actual, estimate }: EarningsEvent): string => {
  const parts = [
    ...(actual === null ? [] : [`EPS ${amount.format(actual)}`]),
    ...(estimate === null ? [] : [`預估 ${amount.format(estimate)}`]),
  ];
  const surprise = actual === null || !estimate ? null : (actual - estimate) / Math.abs(estimate);
  return parts.join('，') + (surprise === null ? '' : `（${percent.format(surprise)}）`);
};

const nameSplit = ({ ratio }: SplitEvent, { market }: Described): string => {
  if (ratio >= 1) {
    return '分割';
  }
  return market === 'tw' ? '減資' : '反向分割';
};

export const toChartMark = (event: MarketEvent, instrument: Described): ChartMark => {
  const { kind, time } = event;
  const base = { id: `${kind}:${time}`, kind, time };
  switch (event.kind) {
    case 'dividend':
      return { ...base, text: describeDividend(event, instrument), title: nameDividend(event) };
    case 'earnings':
      return { ...base, text: describeEarnings(event), title: `${event.quarter} 財報` };
    case 'split':
      return {
        ...base,
        text: `1 股變 ${amount.format(event.ratio)} 股`,
        title: nameSplit(event, instrument),
      };
  }
};

/** The next dividend and the next report in one line: `除息 12/29 現金股利 6 元 · 財報 1/14`. */
export const describeUpcoming = (
  events: MarketEvent[],
  { currency, timeZone }: Described,
  now: number,
): string => {
  const upcoming = events.filter(({ time }) => time > now);
  const dividend = upcoming.find((event) => event.kind === 'dividend');
  const earnings = upcoming.find((event) => event.kind === 'earnings');
  return [
    ...(dividend
      ? [
          [
            nameDividend(dividend),
            formatDay(dividend.time, timeZone),
            ...describePayout(dividend, currency),
          ].join(' '),
        ]
      : []),
    ...(earnings
      ? [`財報 ${formatDay(earnings.time, timeZone)}${earnings.isDateEstimated ? '（預估）' : ''}`]
      : []),
  ].join(' · ');
};
