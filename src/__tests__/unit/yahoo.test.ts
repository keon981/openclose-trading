import type { ChartResultArray } from 'yahoo-finance2/modules/chart';
import type { Quote } from 'yahoo-finance2/modules/quote';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Instrument } from '../../market/types.ts';
import { fetchYahooBars, toBars, toQuoteSnapshot, type YahooClient } from '../../market/yahoo.ts';

const STOCK: Instrument = {
  currency: 'TWD',
  delayMinutes: 20,
  exchange: 'TWSE',
  id: '2330',
  market: 'tw',
  minTick: 0.01,
  name: '台積電',
  sourceSymbol: '2330.TW',
  timeZone: 'Asia/Taipei',
  type: 'stock',
};
const INDEX: Instrument = { ...STOCK, id: '^TWII', sourceSymbol: '^TWII', type: 'index' };
const FUTURES: Instrument = {
  ...STOCK,
  id: 'ES=F',
  market: 'futures',
  sourceSymbol: 'ES=F',
  timeZone: 'America/New_York',
  type: 'futures',
};

type ChartRow = ChartResultArray['quotes'][number];

const toRow = (time: string, row: Partial<ChartRow> = {}): ChartRow => ({
  close: 10,
  date: new Date(time),
  high: 12,
  low: 9,
  open: 11,
  volume: 100,
  ...row,
});

const toChart = (quotes: ChartRow[], meta: object = {}): ChartResultArray =>
  ({ meta, quotes }) as ChartResultArray;

const FLAT = { close: 10, high: 10, low: 10, open: 10, volume: 0 };

describe('toBars', () => {
  it('should drop the daily bar made up for a day without trading', () => {
    const chart = toChart([toRow('2026-12-23T01:00:00Z'), toRow('2026-12-24T01:00:00Z', FLAT)]);
    expect(toBars(chart, STOCK, '1d').map(({ time }) => time)).toEqual([Date.UTC(2026, 11, 23)]);
  });

  it('should drop a day that comes with an open of 0, and keep the prices below it', () => {
    const oil = { close: -37.63, high: 17.85, low: -40.32, open: -14 };
    const chart = toChart([
      toRow('2026-12-22T01:00:00Z', { open: 0 }),
      toRow('2026-12-23T01:00:00Z'),
      toRow('2026-12-24T01:00:00Z', oil),
    ]);
    expect(toBars(chart, STOCK, '1d').map(({ open }) => open)).toEqual([11, -14]);
    expect(toBars(chart, STOCK, '1w')).toMatchObject([{ low: -40.32, open: 11 }]);
  });

  it('should keep a flat minute without volume', () => {
    const chart = toChart([toRow('2026-12-24T01:00:00Z', FLAT), toRow('2026-12-24T01:01:00Z')]);
    expect(toBars(chart, STOCK, '1m')).toHaveLength(2);
  });

  it('should keep the flat day of an index, which never has a volume', () => {
    expect(toBars(toChart([toRow('2026-12-24T01:00:00Z', FLAT)]), INDEX, '1d')).toHaveLength(1);
  });

  it('should close the newest daily bar at the market price when it has no close yet', () => {
    const chart = toChart(
      [
        toRow('2026-12-22T01:00:00Z', { close: null }),
        toRow('2026-12-23T01:00:00Z'),
        toRow('2026-12-24T01:00:00Z', { close: null }),
      ],
      { regularMarketPrice: 13 },
    );
    const bars = toBars(chart, STOCK, '1d');
    expect(bars.map(({ close }) => close)).toEqual([10, 13]);
    expect(bars[1].high).toBe(13);
  });

  it('should name a futures day after the date it ends on', () => {
    const chart = toChart([toRow('2026-12-20T23:00:00Z')]);
    expect(toBars(chart, FUTURES, '1d')[0].time).toBe(Date.UTC(2026, 11, 21));
  });

  it('should build the months of futures from their days', () => {
    const chart = toChart([
      toRow('2026-11-30T05:00:00Z', { close: 11, high: 14 }),
      toRow('2026-12-01T05:00:00Z', { open: 8 }),
      toRow('2026-12-02T05:00:00Z', { close: 12, high: 15 }),
    ]);
    expect(toBars(chart, FUTURES, '1M')).toEqual([
      { close: 11, high: 14, low: 9, open: 11, time: Date.UTC(2026, 10, 1), volume: 100 },
      { close: 12, high: 15, low: 9, open: 8, time: Date.UTC(2026, 11, 1), volume: 200 },
    ]);
  });
});

describe('toBars with dividends taken out', () => {
  const chart = toChart(
    [
      toRow('2026-12-08T01:00:00Z', { adjclose: 9, close: 10 }),
      toRow('2026-12-10T01:00:00Z', { adjclose: 10, close: 10 }),
      toRow('2026-12-11T01:00:00Z', { close: null }),
    ],
    { regularMarketPrice: 11 },
  );

  it('should scale the prices of a day, but not its volume', () => {
    const [bar] = toBars(chart, STOCK, '1d', true);
    expect([bar.open, bar.high, bar.low, bar.close, bar.volume]).toEqual([9.9, 10.8, 8.1, 9, 100]);
  });

  it('should build a week from its adjusted days', () => {
    const bars = toBars(chart, STOCK, '1w', true);
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({ close: 11, low: 8.1, open: 9.9, volume: 300 });
  });

  it('should leave the prices alone unless asked', () => {
    expect(toBars(chart, STOCK, '1d')[0].close).toBe(10);
  });
});

describe('fetchYahooBars', () => {
  const NOW = Date.parse('2026-12-24T06:00:00Z');
  const query = { countBack: 2, instrument: STOCK, timeframe: '1d' } as const;
  const createClient = (chart: () => Promise<ChartResultArray>) => {
    const mock = vi.fn<(symbol: string, options: object) => Promise<ChartResultArray>>(chart);
    return { client: { chart: mock } as unknown as YahooClient, mock };
  };
  const EMPTY = new Error("Data doesn't exist for startDate = 1, endDate = 2");

  it('should return the last bars asked for, oldest first', async () => {
    const { client, mock } = createClient(async () =>
      toChart(['21', '22', '23'].map((day) => toRow(`2026-12-${day}T01:00:00Z`))),
    );
    const bars = await fetchYahooBars(client, query, NOW);
    expect(bars.map(({ time }) => time)).toEqual([Date.UTC(2026, 11, 22), Date.UTC(2026, 11, 23)]);
    expect(mock).toHaveBeenCalledWith('2330.TW', expect.not.objectContaining({ period2: NOW }));
  });

  it('should leave out what is not older than the bar it pages back from', async () => {
    const { client } = createClient(async () =>
      toChart(['21', '22', '23'].map((day) => toRow(`2026-12-${day}T01:00:00Z`))),
    );
    const bars = await fetchYahooBars(client, { ...query, before: Date.UTC(2026, 11, 22) }, NOW);
    expect(bars.map(({ time }) => time)).toEqual([Date.UTC(2026, 11, 21)]);
  });

  it('should look further back while a range holds no bars', async () => {
    const { client, mock } = createClient(async () => toChart([toRow('2026-06-01T01:00:00Z')]));
    mock.mockRejectedValueOnce(EMPTY).mockResolvedValueOnce(toChart([]));
    const bars = await fetchYahooBars(client, { ...query, before: Date.UTC(2026, 11, 1) }, NOW);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(bars).toHaveLength(1);
  });

  it('should end where the source keeps no older bars', async () => {
    const { client } = createClient(async () => {
      throw EMPTY;
    });
    await expect(fetchYahooBars(client, { ...query, timeframe: '1m' }, NOW)).resolves.toEqual([]);
  });

  it('should pass on any other failure', async () => {
    const { client } = createClient(async () => {
      throw new Error('Too Many Requests');
    });
    await expect(fetchYahooBars(client, query, NOW)).rejects.toThrow('Too Many Requests');
  });
});

describe('toQuoteSnapshot', () => {
  const toQuote = (quote: Partial<Quote>): Quote =>
    ({ exchangeDataDelayedBy: 20, ...quote }) as Quote;
  const CLOSING_PRINT = new Date('2026-12-24T05:30:06Z');

  it('should work the previous close out from the change', () => {
    const quote = toQuote({
      marketState: 'REGULAR',
      regularMarketChange: 55,
      regularMarketPreviousClose: 1900,
      regularMarketPrice: 2120,
    });
    expect(toQuoteSnapshot('2330', quote)).toMatchObject({
      id: '2330',
      isMarketClosed: false,
      last: 2120,
      prevClose: 2065,
    });
  });

  it('should call the market closed outside its regular hours, on holidays too', () => {
    const quote = toQuote({
      marketState: 'PRE',
      regularMarketPrice: 1,
      regularMarketTime: CLOSING_PRINT,
    });
    const nextMorning = Date.parse('2026-12-25T02:00:00Z');
    expect(toQuoteSnapshot('2330', quote, nextMorning)?.isMarketClosed).toBe(true);
  });

  it('should wait for the late prices of a market that has just closed', () => {
    const isClosedAt = (now: string, lastTrade: Date): boolean | undefined => {
      const quote = toQuote({
        marketState: 'CLOSED',
        regularMarketPrice: 1,
        regularMarketTime: lastTrade,
      });
      return toQuoteSnapshot('2330', quote, Date.parse(now))?.isMarketClosed;
    };
    expect(isClosedAt('2026-12-24T05:31:00Z', new Date('2026-12-24T05:11:30Z'))).toBe(false);
    expect(isClosedAt('2026-12-24T05:50:00Z', CLOSING_PRINT)).toBe(false);
    expect(isClosedAt('2026-12-24T05:50:06Z', CLOSING_PRINT)).toBe(true);
  });

  it('should return null without a price', () => {
    expect(toQuoteSnapshot('2330', toQuote({ marketState: 'CLOSED' }))).toBeNull();
  });
});
