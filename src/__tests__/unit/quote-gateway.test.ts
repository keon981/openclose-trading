import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('void/env', () => ({ env: {} }));
vi.mock('void/db', () => ({ db: {}, sql: () => undefined }));
vi.mock('void/durable', () => ({ defineDurableState: (options: unknown) => options }));
vi.mock('void-fate/server', () => ({
  createVoidFatePublisher: () => ({ update: async () => undefined }),
}));
vi.mock('../../fate/live.ts', () => ({ fateStream: {} }));

const { fetchBrokerQuotes, fetchYahooQuotes, getLiveBroker, saveQuotes } = vi.hoisted(() => ({
  fetchBrokerQuotes: vi.fn<(broker: object, instruments: { id: string }[]) => Promise<object[]>>(),
  fetchYahooQuotes: vi.fn<() => Promise<object[]>>(),
  getLiveBroker: vi.fn<() => object | undefined>(),
  saveQuotes: vi.fn<(quotes: object[]) => Promise<string[]>>(),
}));
vi.mock('../../market/brokers.ts', () => ({
  fetchBrokerQuotes,
  getLiveBroker,
  QUOTES_A_MINUTE: { fubon: 240, fugle: 40 },
}));
vi.mock('../../market/yahoo.ts', () => ({ createYahooClient: () => ({}), fetchYahooQuotes }));
vi.mock('../../market/sessions.ts', () => ({ expectsPrices: () => true }));
vi.mock('../../server/catalog.ts', () => ({
  readInstruments: async (ids: string[]) =>
    ids.map((id) => ({
      id,
      market: id === '2330' || id.startsWith('^TW') ? 'tw' : 'us',
      type: id.startsWith('^') ? 'index' : 'stock',
    })),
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

beforeEach(() => {
  fetchBrokerQuotes.mockReset().mockResolvedValue([]);
  getLiveBroker.mockReset().mockReturnValue({ id: 'fugle', name: '富果' });
});

describe('asking once for the prices of Taiwan', () => {
  const { alarm } = QuoteGateway as unknown as { alarm: (context: object) => Promise<void> };

  /** What is saved of a round in which Yahoo answers with `quotes`, and what is still to ask for. */
  const poll = async (quotes: { id: string }[]) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchYahooQuotes.mockReset().mockResolvedValue(quotes);
    saveQuotes.mockReset().mockResolvedValue([]);
    const state = {
      catalogDueAt: Infinity,
      leases: { '2330': Infinity, '^TWII': Infinity, '^TWOII': Infinity },
      settled: {},
      sources: {},
    };
    await alarm({ setAlarm: async () => undefined, state });
    return { saved: saveQuotes.mock.calls.flatMap(([saved]) => saved), state };
  };

  it('should get the index that Yahoo lacks from the broker, and nothing else', async () => {
    fetchBrokerQuotes.mockResolvedValue([{ id: '^TWOII' }]);
    const { saved } = await poll([{ id: '^TWII' }]);
    expect(fetchBrokerQuotes.mock.calls.map(([, asked]) => asked.map(({ id }) => id))).toEqual([
      ['^TWOII'],
    ]);
    expect(saved).toEqual([{ id: '^TWII' }, { id: '^TWOII' }]);
  });

  it('should keep what Yahoo has without a key, or when the broker fails', async () => {
    getLiveBroker.mockReturnValue(undefined);
    expect((await poll([{ id: '^TWII' }])).saved).toEqual([{ id: '^TWII' }]);
    expect(fetchBrokerQuotes).not.toHaveBeenCalled();

    getLiveBroker.mockReturnValue({ id: 'fugle', name: '富果' });
    fetchBrokerQuotes.mockRejectedValue(new Error('down'));
    const { saved, state } = await poll([{ id: '^TWII' }]);
    expect(saved).toEqual([{ id: '^TWII' }]);
    expect(state.sources).toMatchObject({ taiwan: { failures: 0 } });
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
