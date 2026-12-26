import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';

const ROWS = [
  { Trading_Volume: 12541527, close: 152, date: '1994-09-13', max: 152, min: 152, open: 152 },
  { Trading_Volume: 0, close: 0, date: '1994-09-14', max: 0, min: 0, open: 0 },
  { Trading_Volume: 14879244, close: 2120, date: '2026-12-24', max: 2140, min: 2095, open: 2100 },
];

const env = vi.hoisted((): { FINMIND_TOKEN?: string } => ({}));
vi.mock('void/env', () => ({ env }));

beforeEach(() => {
  env.FINMIND_TOKEN = '';
  vi.resetModules();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const stubAnswer = (answer: () => Response) => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer());
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

it('should read daily prices and leave out a day without trading', async () => {
  const fetch = stubAnswer(() => Response.json({ data: ROWS, msg: 'success', status: 200 }));
  const { fetchTaiwanPrices } = await import('../../market/taiwan-prices.ts');
  expect(await fetchTaiwanPrices('2330', { isAdjusted: false })).toEqual([
    { close: 152, high: 152, low: 152, open: 152, time: Date.UTC(1994, 8, 13), volume: 12541527 },
    {
      close: 2120,
      high: 2140,
      low: 2095,
      open: 2100,
      time: Date.UTC(2026, 11, 24),
      volume: 14879244,
    },
  ]);
  expect(fetch.mock.calls[0][0]).toContain('dataset=TaiwanStockPrice&start_date=1994-01-01');
});

it('should leave FinMind alone for ten minutes once it has no requests left', async () => {
  const fetch = stubAnswer(() => Response.json({ msg: 'limit', status: 402 }, { status: 402 }));
  const { FinMindLimitError, LIMIT_BREAK } = await import('../../market/finmind.ts');
  const { fetchTaiwanPrices } = await import('../../market/taiwan-prices.ts');

  await expect(fetchTaiwanPrices('2330', { isAdjusted: false })).rejects.toBeInstanceOf(
    FinMindLimitError,
  );
  await expect(fetchTaiwanPrices('2317', { isAdjusted: false })).rejects.toBeInstanceOf(
    FinMindLimitError,
  );
  expect(fetch).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(LIMIT_BREAK);
  await expect(fetchTaiwanPrices('2317', { isAdjusted: false })).rejects.toBeInstanceOf(
    FinMindLimitError,
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

const refuse = async (status: number, msg: string) => {
  const fetch = stubAnswer(() => Response.json({ msg, status }, { status }));
  const errors = await import('../../market/finmind.ts');
  const { fetchTaiwanPrices } = await import('../../market/taiwan-prices.ts');
  const ask = () =>
    fetchTaiwanPrices('2330', { isAdjusted: true }).catch((error: unknown) => error);
  return { ...errors, ask, fetch };
};

it('should tell a plan that is too low from a key that is wrong', async () => {
  const { ask, FinMindPlanError } = await refuse(
    400,
    'Your level is free. Please update your user level.',
  );
  expect(await ask()).toBeInstanceOf(FinMindPlanError);

  stubAnswer(() => Response.json({ msg: 'Token is illegal.', status: 400 }, { status: 400 }));
  expect(await ask()).toMatchObject({ name: 'SourceRefusal', reason: 'FinMind 的金鑰無效' });
});

it('should not take any other bad request for a matter of the plan', async () => {
  const { ask } = await refuse(400, 'start_date parameter is missing.');
  expect(await ask()).toMatchObject({ name: 'Error' });
  stubAnswer(() => new Response('<html>', { status: 502 }));
  expect(await ask()).toMatchObject({ name: 'Error' });
});

it('should leave FinMind alone for half an hour once it blocks the address', async () => {
  const { ask, fetch, FinMindBlockedError } = await refuse(403, 'ip banned');
  expect(await ask()).toBeInstanceOf(FinMindBlockedError);
  expect(await ask()).toBeInstanceOf(FinMindBlockedError);
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(30 * 60_000);
  await ask();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('should send the key only when there is one', async () => {
  const fetch = stubAnswer(() => Response.json({ data: [] }));
  const { fetchTaiwanPrices } = await import('../../market/taiwan-prices.ts');
  await fetchTaiwanPrices('2330', { isAdjusted: false });
  env.FINMIND_TOKEN = 'key';
  await fetchTaiwanPrices('2330', { isAdjusted: false });
  expect(fetch.mock.calls.map(([, { headers }]) => headers)).toEqual([
    {},
    { Authorization: 'Bearer key' },
  ]);
});
