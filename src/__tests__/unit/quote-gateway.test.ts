import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('void/env', () => ({ env: {} }));
vi.mock('void/db', () => ({ db: {}, sql: () => undefined }));
vi.mock('void/durable', () => ({ defineDurableState: (options: unknown) => options }));
vi.mock('void-fate/server', () => ({
  createVoidFatePublisher: () => ({ update: async () => undefined }),
}));
vi.mock('../../fate/live.ts', () => ({ fateStream: {} }));

const { fetchYahooQuotes, saveQuotes } = vi.hoisted(() => ({
  fetchYahooQuotes: vi.fn<() => Promise<object[]>>(),
  saveQuotes: vi.fn<() => Promise<string[]>>(),
}));
vi.mock('../../market/brokers.ts', () => ({
  fetchBrokerQuotes: async () => [],
  getLiveBroker: () => ({ id: 'fugle', name: '富果' }),
  QUOTES_A_MINUTE: { fubon: 240, fugle: 40 },
}));
vi.mock('../../market/yahoo.ts', () => ({ createYahooClient: () => ({}), fetchYahooQuotes }));
vi.mock('../../market/sessions.ts', () => ({ expectsPrices: () => true }));
vi.mock('../../server/catalog.ts', () => ({
  readInstruments: async (ids: string[]) =>
    ids.map((id) => ({ id, market: id === '2330' ? 'tw' : 'us' })),
}));
vi.mock('../../server/futures.ts', () => ({}));
vi.mock('../../server/quotes.ts', () => ({ saveQuotes }));

const { paceBroker, QuoteGateway } = await import('../../../durable-objects/quote-gateway.ts');

describe('paceBroker', () => {
  it.each([
    [40, 1, { batch: 1, wait: 3000 }],
    [40, 7, { batch: 1, wait: 1500 }],
    [240, 2, { batch: 2, wait: 3000 }],
    [240, 100, { batch: 4, wait: 1000 }],
  ])('should keep to %i requests a minute for %i symbols', (perMinute, count, pace) => {
    expect(paceBroker(perMinute, count)).toEqual(pace);
  });
});

describe('polling a market that brings nothing new', () => {
  const NOW = Date.parse('2026-12-24T15:00:00Z');
  const MINUTE = 60_000;
  const { alarm } = QuoteGateway as unknown as { alarm: (context: object) => Promise<void> };

  const createGateway = (name: 'broker' | 'yahoo' = 'yahoo') => {
    const setAlarm = vi.fn<(time: number) => Promise<void>>(async () => undefined);
    const state = {
      catalogDueAt: Infinity,
      leases: { [name === 'broker' ? '2330' : 'AAPL']: Infinity },
      liveUntil: name === 'broker' ? Infinity : 0,
      settled: {},
      sources: { [name]: { failures: 0, nextPollAt: 0 } },
    };
    /** How long the gateway waits for the source after it asked `minutes` into the day. */
    const poll = async (minutes: number): Promise<number> => {
      vi.setSystemTime(NOW + minutes * MINUTE);
      state.sources[name].nextPollAt = 0;
      await alarm({ setAlarm, state });
      return state.sources[name].nextPollAt - Date.now();
    };
    return poll;
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchYahooQuotes.mockReset().mockResolvedValue([]);
    saveQuotes.mockReset().mockResolvedValue([]);
  });

  it('should ask less often once that lasted 25 minutes, however many polls it took', async () => {
    const poll = createGateway();
    expect([await poll(0), await poll(24), await poll(25)]).toEqual([15_000, 15_000, 5 * MINUTE]);
  });

  it('should ask the broker less often after 5 minutes already', async () => {
    const poll = createGateway('broker');
    expect([await poll(0), await poll(4.9), await poll(5)]).toEqual([3000, 3000, 30_000]);
  });

  it('should start over with a new price, and after a failure', async () => {
    const poll = createGateway();
    await poll(0);
    saveQuotes.mockResolvedValueOnce(['AAPL']);
    await poll(20);
    expect(await poll(30)).toBe(15_000);
    fetchYahooQuotes.mockRejectedValueOnce(new Error('down'));
    await poll(50);
    expect(await poll(60)).toBe(15_000);
    expect(await poll(85)).toBe(5 * MINUTE);
  });
});
