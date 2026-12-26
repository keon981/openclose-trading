import { TAIEX } from '../market/catalog.ts';
import { hasChips, hasFlows, type ChipDay } from '../market/chips.ts';
import { isSeriesCurrent } from '../market/daily-series.ts';
import { fetchHolderDistributions, type HolderDistribution } from '../market/fundamentals.ts';
import { fetchChipReports, readChipDays } from '../market/taiwan-chips.ts';
import type { Instrument } from '../market/types.ts';
import type { ReportAnswer } from '../rpc/report.ts';
import { createCache } from './cache.ts';
import { addDays, getTaiwanDate } from './collection/jobs.ts';
import { loadDailyBars } from './daily-bars.ts';
import { loadReport, refetchReport, type ReportSource } from './saved-reports.ts';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

const EARLIEST = '2000-01-01';
/** Read again with the new days, in case the exchanges corrected them. */
const REVISED_DAYS = 10;
const WHOLE_HISTORY = 20_000;
/** The custodian's week ends on a Friday, and is out on the Saturday of the week after. */
const NEXT_WEEK = 8 * DAY;
const HOLDERS_RETRY = 6 * HOUR;

const rememberHolders = createCache<Map<string, HolderDistribution>>(1);

/** The newest day with everything in: the margin report is out hours after the other one. */
const findNewestDay = (days: ChipDay[]): number => {
  const recent = days.slice(-REVISED_DAYS);
  const newest = recent.findLast(({ margin }) => margin !== null) ?? recent.at(-1);
  return newest ? Date.parse(newest.date) : 0;
};

/** The days the market was open from a date on, whether or not the stock traded. */
const loadTradingDates = async (instrument: Instrument, from: string): Promise<string[]> => {
  const query = { instrument, isAdjusted: false };
  const { bars } = await loadDailyBars({ ...query, countBack: WHOLE_HISTORY });
  const market = await loadDailyBars({
    countBack: Math.ceil((Date.now() - Date.parse(from)) / DAY),
    instrument: TAIEX,
    isAdjusted: false,
  });
  // The index may not go back as far as the stock.
  const dates = [...bars, ...market.bars].map(({ time }) =>
    new Date(time).toISOString().slice(0, 10),
  );
  return [...new Set(dates)].toSorted();
};

/**
 * Puts in the days the market was open that no report has the stock on, which are days of zeros. The
 * margin report has a stock traded on margin on every day, so the last day of that one is the last
 * that is out. Any other is only reported when the institutions trade it: it had none up to yesterday.
 * What the institutions did before their reports begin is not known, which is not zero.
 */
const fillDays = (days: ChipDay[], tradingDates: string[]): ChipDay[] => {
  const last = days.at(-1);
  if (!last) {
    return days;
  }
  const end = last.margin === null ? addDays(getTaiwanDate(), -1) : last.date;
  const since = days.find(hasFlows)?.date;
  const known = new Set(days.map(({ date }) => date));
  const missing = tradingDates
    .filter((date) => date > days[0].date && date <= end && !known.has(date))
    .map((date) => {
      const net = since !== undefined && date >= since ? 0 : null;
      return { date, dealer: net, foreign: net, margin: null, short: null, trust: net };
    });
  return [...days, ...missing].toSorted((a, b) => a.date.localeCompare(b.date));
};

const fetchDays = async (instrument: Instrument, known: ChipDay[]): Promise<ChipDay[]> => {
  const last = known.at(-1);
  const from = last ? addDays(last.date, -REVISED_DAYS) : EARLIEST;
  const reports = await fetchChipReports(instrument.id, from);
  const tradingDates = await loadTradingDates(instrument, from);
  const added = readChipDays(reports, {
    flowsSince: known.find(hasFlows)?.date,
    tradingDates,
  });
  const days =
    added.length > 0 ? [...known.filter(({ date }) => date < added[0].date), ...added] : known;
  return fillDays(days, tradingDates);
};

const describeChips = (instrument: Instrument): ReportSource<ChipDay> => ({
  fetchRows: (known) => fetchDays(instrument, known),
  isCurrent: ({ checkedAt, rows }) => isSeriesCurrent({ checkedAt, newest: findNewestDay(rows) }),
  kind: 'chips',
  symbol: instrument.id,
});

/** The custodian lists every stock at once, and only its newest week. */
const describeHolders = ({ id }: Instrument): ReportSource<HolderDistribution> => ({
  async fetchRows(known) {
    const listed = await rememberHolders('newest', HOUR, async () => {
      const rows = await fetchHolderDistributions();
      return new Map(rows.map((row) => [row.symbol, row]));
    });
    const newest = listed.get(id);
    return newest && known.every(({ date }) => date < newest.date) ? [...known, newest] : known;
  },
  isCurrent({ checkedAt, rows }) {
    const newest = rows.at(-1);
    const isLatest = newest && Date.now() < Date.parse(newest.date) + NEXT_WEEK;
    return isLatest || Date.now() - checkedAt < HOLDERS_RETRY;
  },
  kind: 'holders',
  symbol: id,
});

/** Every trading day known of a Taiwan stock, oldest first. */
export const loadChipDays = async (instrument: Instrument): Promise<ReportAnswer<ChipDay>> =>
  hasChips(instrument) ? loadReport(describeChips(instrument)) : { isLimited: false, rows: [] };

/** Every week seen of who holds a Taiwan stock, oldest first. */
export const loadHolderWeeks = async (instrument: Instrument): Promise<HolderDistribution[]> =>
  hasChips(instrument) ? (await loadReport(describeHolders(instrument))).rows : [];

/** Gets the days again. The weeks stay: older ones than the newest cannot be had any more. */
export const refetchChips = async (instrument: Instrument): Promise<void> => {
  if (hasChips(instrument)) {
    await refetchReport(describeChips(instrument));
  }
};
