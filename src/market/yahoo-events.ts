import type { ChartResultArray } from 'yahoo-finance2/modules/chart';
import { z } from 'zod';
import { sortEvents, type EarningsEvent, type MarketEvent, type SplitEvent } from './events.ts';
import type { Instrument } from './types.ts';
import type { YahooClient } from './yahoo.ts';

/** Yahoo leaves figures out at times, which its client takes for a failure, so this checks instead. */
const COMPANY_SUMMARY = z.object({
  calendarEvents: z
    .object({
      earnings: z.object({
        earningsAverage: z.number().optional(),
        earningsDate: z.array(z.date()),
        isEarningsDateEstimate: z.boolean().optional(),
      }),
      exDividendDate: z.date().optional(),
    })
    .optional(),
  earnings: z
    .object({
      earningsChart: z.object({
        quarterly: z.array(
          z.object({
            actual: z.number().optional(),
            calendarQuarter: z.string(),
            estimate: z.number().optional(),
            reportedDate: z.date().optional(),
          }),
        ),
      }),
    })
    .optional(),
});

export type CompanySummary = z.output<typeof COMPANY_SUMMARY>;

type ChartEvents = ChartResultArray['events'];

/** `3Q2026` as `2026 Q3`. */
const formatQuarter = (quarter: string): string => quarter.replace(/^(\d)Q(\d{4})$/, '$2 Q$1');

/** The dividends as they were paid: Yahoo divides them by the splits that came after. */
const readPastEvents = ({
  dividends = [],
  splits = [],
}: NonNullable<ChartEvents>): MarketEvent[] => {
  const splitEvents = splits.map(({ date, denominator, numerator }): SplitEvent => ({
    kind: 'split',
    ratio: numerator / denominator,
    time: date.getTime(),
  }));
  return [
    ...splitEvents,
    ...dividends.map(({ amount, date }): MarketEvent => {
      const time = date.getTime();
      const later = splitEvents.filter((split) => split.time > time);
      const cash = later.reduce((paid, { ratio }) => paid * ratio, amount);
      return { cash, kind: 'dividend', paidOn: null, stock: 0, time };
    }),
  ];
};

const readEarnings = (
  { calendarEvents, earnings }: CompanySummary,
  now: number,
): EarningsEvent[] => {
  const past = earnings?.earningsChart.quarterly ?? [];
  const next = calendarEvents?.earnings;
  const nextTime = next?.earningsDate.at(0)?.getTime() ?? 0;
  return [
    ...past.flatMap(({ actual, calendarQuarter, estimate, reportedDate }) =>
      reportedDate
        ? {
            actual: actual ?? null,
            estimate: estimate ?? null,
            isDateEstimated: false,
            kind: 'earnings' as const,
            quarter: formatQuarter(calendarQuarter),
            time: reportedDate.getTime(),
          }
        : [],
    ),
    ...(nextTime > now
      ? [
          {
            actual: null,
            estimate: next?.earningsAverage ?? null,
            isDateEstimated: next?.isEarningsDateEstimate ?? true,
            kind: 'earnings' as const,
            quarter: null,
            time: nextTime,
          },
        ]
      : []),
  ];
};

export const readYahooEvents = (
  chartEvents: ChartEvents,
  summary: CompanySummary,
  now: number,
): MarketEvent[] => {
  const nextDividend = summary.calendarEvents?.exDividendDate?.getTime() ?? 0;
  return sortEvents([
    ...readPastEvents(chartEvents ?? {}),
    ...readEarnings(summary, now),
    ...(nextDividend > now
      ? [{ cash: null, kind: 'dividend' as const, paidOn: null, stock: 0, time: nextDividend }]
      : []),
  ]);
};

/** Funds have no company behind them, and Yahoo answers with an error. */
const fetchCompanySummary = async (
  client: YahooClient,
  symbol: string,
): Promise<CompanySummary> => {
  try {
    const summary = await client.quoteSummary(
      symbol,
      { modules: ['calendarEvents', 'earnings'] },
      { validateResult: false },
    );
    return COMPANY_SUMMARY.parse(summary);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('No fundamentals data')) {
      return {};
    }
    throw error;
  }
};

/** Dividends, splits and earnings reports, oldest first, with the next ones Yahoo expects. */
export const fetchYahooEvents = async (
  client: YahooClient,
  { sourceSymbol }: Pick<Instrument, 'sourceSymbol'>,
  now = Date.now(),
): Promise<MarketEvent[]> => {
  const [{ events }, summary] = await Promise.all([
    // The longest interval keeps the bars, which are not needed, few.
    client.chart(sourceSymbol, { events: 'div|split', interval: '3mo', period1: 0 }),
    fetchCompanySummary(client, sourceSymbol),
  ]);
  return readYahooEvents(events, summary, now);
};
