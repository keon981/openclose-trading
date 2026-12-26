import { expect, it, vi } from 'vite-plus/test';
import type { Bar, BarsQuery, Instrument } from '../../market/types.ts';

const { fetchYahooBars, loadBrokerBars, loadFuturesBars } = vi.hoisted(() => ({
  fetchYahooBars: vi.fn<() => Promise<Bar[]>>(),
  loadBrokerBars: vi.fn<() => Promise<Bar[]>>(),
  loadFuturesBars: vi.fn<(query: BarsQuery) => Promise<Bar[]>>(),
}));
vi.mock('../../../durable-objects/bar-retry.ts', () => ({ BarRetry: {} }));
vi.mock('../../market/brokers.ts', () => ({
  getHistoryBroker: () => ({ id: 'fugle', name: '富果' }),
}));
vi.mock('../../market/yahoo.ts', () => ({ createYahooClient: () => ({}), fetchYahooBars }));
vi.mock('../../server/broker-bars.ts', () => ({ loadBrokerBars }));
vi.mock('../../server/collection/derivative-jobs.ts', () => ({
  catchUpDerivatives: async () => false,
}));
vi.mock('../../server/daily-bars.ts', () => ({}));
vi.mock('../../server/futures.ts', () => ({ loadFuturesBars }));

const { loadBars } = await import('../../server/bars.ts');

const toBar = (close: number): Bar => ({ close, high: 1, low: 1, open: 1, time: 0, volume: 1 });

it('should not name one source for the bars it remembers of another', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  fetchYahooBars.mockResolvedValue([toBar(1)]);
  loadBrokerBars.mockRejectedValueOnce(new Error('down')).mockResolvedValue([toBar(2)]);
  const instrument = { id: '^TWII', market: 'tw', type: 'index' } as Instrument;
  const query = { countBack: 5, instrument, timeframe: '1w' } as const;
  expect(await loadBars(query)).toMatchObject({
    bars: [toBar(1)],
    isStandIn: true,
    source: 'yahoo',
  });
  expect(await loadBars(query)).toMatchObject({
    bars: [toBar(2)],
    isStandIn: false,
    source: 'fugle',
  });
});

it.each(['1w', '1M'] as const)(
  'should ask the broker first for an index by %s',
  async (timeframe) => {
    fetchYahooBars.mockClear();
    loadBrokerBars.mockReset().mockResolvedValue([toBar(2)]);
    const instrument = { id: '^TWOII', market: 'tw', type: 'index' } as Instrument;
    const answer = await loadBars({ countBack: 5, instrument, timeframe });
    expect(answer).toMatchObject({ isStandIn: false, source: 'fugle' });
    expect(fetchYahooBars).not.toHaveBeenCalled();
  },
);

it('should remember the bars of futures apart from the adjusted ones', async () => {
  loadFuturesBars.mockImplementation(async ({ isAdjusted }) => [toBar(isAdjusted ? 2 : 1)]);
  const instrument = { id: 'TXF1!', market: 'taifex', sourceSymbol: 'TX', type: 'futures' };
  const query = { countBack: 5, instrument: instrument as Instrument, timeframe: '1w' } as const;
  expect((await loadBars({ ...query, isAdjusted: true })).bars).toEqual([toBar(2)]);
  expect((await loadBars({ ...query, isAdjusted: false })).bars).toEqual([toBar(1)]);
});
