import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { TAIWAN_FUTURES } from '../../market/taiwan-futures.ts';

const queryRows = vi.hoisted(() => vi.fn<() => Promise<unknown[]>>());
vi.mock('void/db', () => ({ sql: vi.fn() }));
vi.mock('../../server/query.ts', () => ({ queryRows }));

const { loadFuturesBars } = await import('../../server/futures.ts');

const [instrument] = TAIWAN_FUTURES;
const toSession = (date: string, contract: string, price: number) => ({
  close: price,
  contract,
  date,
  high: price,
  low: price,
  open: price,
  volume: 10,
});
/** One week, with the change to the next contract in the middle of it. */
const SESSIONS = [
  toSession('2026-12-15', '202612', 100),
  toSession('2026-12-16', '202612', 104),
  toSession('2026-12-17', '202701', 113),
];
const ENDS = [
  { close: 104, contract: '202612', date: '2026-12-16', settlement: null },
  { close: 112, contract: '202701', date: '2026-12-16', settlement: 111 },
];

beforeEach(() => {
  queryRows.mockReset().mockResolvedValueOnce(SESSIONS).mockResolvedValueOnce(ENDS);
});

it('should adjust the days before it puts them together', async () => {
  const query = { countBack: 5, instrument, isAdjusted: true, timeframe: '1w' } as const;
  expect(await loadFuturesBars(query)).toEqual([
    {
      close: 113,
      high: 113,
      low: 108,
      open: 108,
      time: Date.parse('2026-12-14'),
      volume: 30,
    },
  ]);
});

it('should show the prices as they were traded unless it is asked not to', async () => {
  const bars = await loadFuturesBars({ countBack: 5, instrument, timeframe: '1w' });
  expect(bars).toMatchObject([{ close: 113, low: 100, open: 100 }]);
  expect(queryRows).toHaveBeenCalledTimes(1);
});
