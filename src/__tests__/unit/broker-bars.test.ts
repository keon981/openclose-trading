import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Broker } from '../../market/brokers.ts';
import type { Bar, Instrument, Timeframe } from '../../market/types.ts';
import { loadBrokerBars } from '../../server/broker-bars.ts';

interface Range {
  from: string;
  to: string;
}

const { fetchBrokerHistory, fetchBrokerToday } = vi.hoisted(() => ({
  fetchBrokerHistory:
    vi.fn<(broker: Broker, query: { timeframe: Timeframe }, range: Range) => Promise<Bar[]>>(),
  fetchBrokerToday: vi.fn<() => Promise<Bar[]>>(),
}));
vi.mock('../../market/brokers.ts', () => ({ fetchBrokerHistory, fetchBrokerToday }));

const BROKER: Broker = { baseUrl: '', headers: {}, id: 'fugle', name: '富果' };
const DAY = 24 * 60 * 60_000;
const at = (clock: string): number => Date.parse(`${clock}:00+08:00`);
const toBar = (time: number): Bar => ({ close: 1, high: 1, low: 1, open: 1, time, volume: 1 });
const toStock = (id: string) => ({ id, timeZone: 'Asia/Taipei', type: 'stock' }) as Instrument;

beforeEach(() => {
  vi.useFakeTimers({ now: at('2026-12-24T10:00') });
  fetchBrokerHistory.mockReset().mockResolvedValue([]);
  fetchBrokerToday.mockReset().mockResolvedValue([]);
});

describe('loadBrokerBars by the week or month', () => {
  it.each([
    ['1w', (date: Date) => date.getUTCDay() === 1],
    ['1M', (date: Date) => date.getUTCDate() === 1],
  ] as const)(
    'should start each request of %s on a period of its own',
    async (timeframe, starts) => {
      fetchBrokerHistory.mockImplementation(async (_broker, _query, { from }) => [
        toBar(Date.parse(from)),
      ]);
      const query = { countBack: 200, instrument: toStock(timeframe), timeframe };
      const bars = await loadBrokerBars(BROKER, query);
      const ranges = fetchBrokerHistory.mock.calls.map(([, , range]) => range);
      expect(ranges.length).toBeGreaterThan(3);
      // The last reaches back to where the history starts.
      for (const [index, { from, to }] of ranges.slice(0, -1).entries()) {
        expect(starts(new Date(from))).toBe(true);
        expect(Date.parse(to) - Date.parse(from)).toBeLessThanOrEqual(360 * DAY);
        expect(Date.parse(ranges[index + 1].to)).toBe(Date.parse(from) - DAY);
      }
      expect(new Set(bars.map(({ time }) => time)).size).toBe(bars.length);
    },
  );
});

describe('loadBrokerBars within the day', () => {
  const morning = ['09:00', '09:01', '09:02'].map((clock) => toBar(at(`2026-12-24T${clock}`)));
  const yesterday = toBar(at('2026-12-23T13:29'));

  it('should have the morning on a page that ends within today', async () => {
    fetchBrokerToday.mockResolvedValue(morning);
    fetchBrokerHistory.mockResolvedValueOnce([yesterday]);
    const query = { countBack: 3, instrument: toStock('a'), timeframe: '1m' } as const;
    const bars = await loadBrokerBars(BROKER, { ...query, before: morning[2].time });
    expect(bars).toEqual([yesterday, morning[0], morning[1]]);
    expect(fetchBrokerHistory.mock.calls[0][2].to).toBe('2026-12-23');
  });

  it('should not ask for today on a page of older days', async () => {
    fetchBrokerHistory.mockResolvedValue([yesterday]);
    const query = { countBack: 3, instrument: toStock('b'), timeframe: '1m' } as const;
    await loadBrokerBars(BROKER, { ...query, before: yesterday.time });
    expect(fetchBrokerToday).not.toHaveBeenCalled();
  });
});
