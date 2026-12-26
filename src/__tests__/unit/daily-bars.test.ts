import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { SeriesState } from '../../market/daily-series.ts';
import type { ExDay } from '../../market/ex-dates.ts';
import type { Bar, Instrument } from '../../market/types.ts';
import type { BarRange, NewBars, SeriesKey } from '../../server/saved-bars.ts';

const DAY = 24 * 60 * 60_000;
const TODAY = Date.parse(new Date().toISOString().slice(0, 10));

const toBar = (daysAgo: number, close: number): Bar => ({
  close,
  high: close,
  low: close,
  open: close,
  time: TODAY - daysAgo * DAY,
  volume: 1,
});

const FINMIND_BARS = [toBar(30, 1), toBar(20, 2), toBar(10, 3)];
const YAHOO_BARS = [toBar(20, 20), toBar(10, 30)];

const listed = new Set<string>();
const saved = new Map<string, NewBars>();
const describeKey = ({ isAdjusted, symbol }: SeriesKey): string => `${symbol}|${isAdjusted}`;

vi.mock('../../server/listed.ts', () => ({
  isListed: async (symbol: string) => listed.has(symbol),
}));
vi.mock('../../server/saved-bars.ts', () => ({
  appendSavedBars: async (key: SeriesKey, { bars, checkedAt }: NewBars) => {
    const known = saved.get(describeKey(key));
    if (known) {
      saved.set(describeKey(key), {
        ...known,
        bars: [...known.bars, ...bars].toSorted((a, b) => a.time - b.time),
        checkedAt,
      });
    }
  },
  readSavedBars: async (key: SeriesKey, { countBack }: BarRange) =>
    saved.get(describeKey(key))?.bars.slice(-countBack) ?? [],
  readSavedState: async (key: SeriesKey): Promise<SeriesState | undefined> => {
    const known = saved.get(describeKey(key));
    return (
      known && { checkedAt: known.checkedAt, newest: known.bars.at(-1)!.time, source: known.source }
    );
  },
  replaceSavedBars: async (key: SeriesKey, series: NewBars) => {
    saved.set(describeKey(key), series);
  },
}));

const fetchTaiwanPrices = vi.hoisted(() =>
  vi.fn<(code: string, options: { from?: string; isAdjusted: boolean }) => Promise<Bar[]>>(),
);
const fetchYahooBars = vi.hoisted(() => vi.fn<() => Promise<Bar[]>>());
vi.mock('../../market/taiwan-prices.ts', () => ({ fetchTaiwanPrices }));
vi.mock('../../market/yahoo.ts', () => ({ createYahooClient: () => ({}), fetchYahooBars }));

const fetchExDays = vi.hoisted(() =>
  vi.fn<(exchange: string, range: { from: string; to: string }) => Promise<Map<string, ExDay[]>>>(),
);
vi.mock('../../market/ex-dates.ts', () => ({ fetchExDays }));

const env = vi.hoisted((): Record<string, string> => ({}));
vi.mock('void/env', () => ({ env }));

const { FinMindBlockedError, FinMindLimitError, FinMindPlanError } =
  await import('../../market/finmind.ts');
const { fillSavedBars, loadDailyBars, refetchDailyBars } =
  await import('../../server/daily-bars.ts');

const createStock = (id: string): Instrument => ({
  currency: 'TWD',
  delayMinutes: 20,
  exchange: 'TWSE',
  id,
  market: 'tw',
  minTick: 0.01,
  name: id,
  sourceSymbol: `${id}.TW`,
  timeZone: 'Asia/Taipei',
  type: 'stock',
});

const load = (id: string, isAdjusted = false) =>
  loadDailyBars({ countBack: 10, instrument: createStock(id), isAdjusted });

const runOut = () => fetchTaiwanPrices.mockRejectedValue(new FinMindLimitError());

/** A broker that knows a bar for each of `days`, and answers for the range it is asked for. */
const answerAsBroker = (days: number[], status = 200) => {
  env.FUGLE_API_KEY = 'key';
  const fetch = vi.fn(async (url: string) => {
    const { searchParams } = new URL(url);
    const [from, to] = ['from', 'to'].map((name) => Date.parse(searchParams.get(name) ?? ''));
    const data = days
      .map((daysAgo) => toBar(daysAgo, daysAgo))
      .filter(({ time }) => time >= from && time <= to)
      .map(({ time, ...bar }) => ({ ...bar, date: new Date(time).toISOString().slice(0, 10) }));
    const found = data.length > 0 ? status : 404;
    return new Response(JSON.stringify({ data }), { status: found });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

beforeEach(() => {
  for (const key of Object.keys(env)) {
    delete env[key];
  }
  vi.unstubAllGlobals();
  listed.clear();
  saved.clear();
  fetchTaiwanPrices.mockReset().mockResolvedValue(FINMIND_BARS);
  fetchYahooBars.mockReset().mockResolvedValue(YAHOO_BARS);
  fetchExDays.mockReset().mockResolvedValue(new Map());
});

describe('loadDailyBars', () => {
  it('should save a listed stock and not ask for it again', async () => {
    listed.add('1');
    const answer = { bars: FINMIND_BARS, isStandIn: false, source: 'finmind' };
    expect(await load('1')).toEqual(answer);
    expect(await load('1')).toEqual(answer);
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(1);
    expect(saved.get('1|false')).toMatchObject({ bars: FINMIND_BARS, source: 'finmind' });
  });

  it('should hold a stock on no watchlist without saving it', async () => {
    await load('2');
    expect(await load('2')).toMatchObject({ bars: FINMIND_BARS, source: 'finmind' });
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(1);
    expect(saved.size).toBe(0);
  });

  it('should ask once when two charts open together', async () => {
    listed.add('3');
    await Promise.all([load('3'), load('3')]);
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(1);
  });

  it('should ask the source it has for the days that came since', async () => {
    listed.add('4');
    saved.set('4|false', { bars: FINMIND_BARS.slice(0, 2), checkedAt: 0, source: 'finmind' });
    fetchTaiwanPrices.mockResolvedValue(FINMIND_BARS.slice(2));
    expect((await load('4')).bars).toEqual(FINMIND_BARS);
    const from = new Date(TODAY - 19 * DAY).toISOString().slice(0, 10);
    expect(fetchTaiwanPrices).toHaveBeenCalledWith('4', { from, isAdjusted: false });
  });

  it('should show Yahoo without saving it while FinMind has no requests left', async () => {
    listed.add('5');
    runOut();
    expect(await load('5')).toEqual({
      bars: YAHOO_BARS,
      isStandIn: true,
      reason: 'FinMind 已達額度上限',
      source: 'yahoo',
    });
    await load('5');
    expect(fetchYahooBars).toHaveBeenCalledTimes(1);
    expect(saved.size).toBe(0);
  });

  it('should keep showing what is saved when the source fails', async () => {
    listed.add('6');
    saved.set('6|false', { bars: FINMIND_BARS, checkedAt: 0, source: 'finmind' });
    fetchTaiwanPrices.mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const answer = { bars: FINMIND_BARS, isStandIn: false, source: 'finmind' };
    expect(await load('6')).toEqual(answer);
    // It does not count as asked, but is left alone for a moment.
    expect(saved.get('6|false')?.checkedAt).toBe(0);
    expect(await load('6')).toEqual(answer);
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(1);
  });

  it('should take Yahoo for what FinMind does not have, and for adjusted prices', async () => {
    listed.add('7');
    fetchTaiwanPrices.mockResolvedValue([]);
    expect(await load('7')).toMatchObject({ bars: YAHOO_BARS, isStandIn: false, source: 'yahoo' });
    expect(await load('7', true)).toMatchObject({ bars: YAHOO_BARS, source: 'yahoo' });
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(1);
  });
});

describe('loadDailyBars of adjusted prices', () => {
  it('should hold those of Yahoo without saving them, of a listed stock too', async () => {
    listed.add('40');
    expect(await load('40', true)).toMatchObject({ bars: YAHOO_BARS, source: 'yahoo' });
    expect(await load('40', true)).toMatchObject({ bars: YAHOO_BARS, source: 'yahoo' });
    expect(fetchYahooBars).toHaveBeenCalledTimes(1);
    expect(saved.size).toBe(0);
  });

  it('should pay no heed to those of Yahoo saved before', async () => {
    listed.add('41');
    const old: NewBars = { bars: [toBar(9, 99)], checkedAt: Date.now(), source: 'yahoo' };
    saved.set('41|true', old);
    expect(await load('41', true)).toMatchObject({ bars: YAHOO_BARS });
    expect(saved.get('41|true')).toBe(old);
    fetchYahooBars.mockResolvedValue([]);
    listed.add('42');
    saved.set('42|true', old);
    expect((await load('42', true)).bars).toEqual([]);
  });

  it('should save those of a source with a key', async () => {
    env.FINMIND_TOKEN = 'paid';
    listed.add('43');
    await load('43', true);
    expect(saved.get('43|true')).toMatchObject({ bars: FINMIND_BARS, source: 'finmind' });
  });

  it('should show what was got again, from Yahoo or in its place', async () => {
    listed.add('44');
    saved.set('44|true', { bars: FINMIND_BARS, checkedAt: Date.now(), source: 'finmind' });
    await refetchDailyBars(createStock('44'), true);
    expect(await load('44', true)).toMatchObject({ bars: YAHOO_BARS, source: 'yahoo' });
    env.FINMIND_TOKEN = 'paid';
    await refetchDailyBars(createStock('44'), true);
    expect(await load('44', true)).toMatchObject({ bars: FINMIND_BARS, source: 'finmind' });
  });
});

describe('loadDailyBars of a broker', () => {
  const fubon = { FUBON_API_KEY: 'key', FUBON_CERT_PATH: 'cert', FUBON_ID: 'id' };
  const bars = [toBar(20, 1)];

  it('should go on with the broker the series is from when there is another', async () => {
    const fetch = answerAsBroker([10]);
    Object.assign(env, fubon);
    listed.add('50');
    saved.set('50|true', { bars, checkedAt: 0, source: 'fubon' });
    expect(await load('50', true)).toMatchObject({ isStandIn: false, source: 'fubon' });
    expect(fetch.mock.calls.length).toBeGreaterThan(0);
    expect(fetch.mock.calls.every(([url]) => url.startsWith('http://127.0.0.1'))).toBe(true);
  });

  it('should not turn to another broker when its key is gone', async () => {
    const fetch = answerAsBroker([10]);
    listed.add('51');
    saved.set('51|true', { bars, checkedAt: 0, source: 'fubon' });
    expect(await load('51', true)).toMatchObject({ isStandIn: true, source: 'yahoo' });
    saved.set('51|true', { bars, checkedAt: Date.now(), source: 'fubon' });
    expect(await load('51', true)).toMatchObject({ bars, isStandIn: false, source: 'fubon' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('loadDailyBars of an index', () => {
  const loadIndex = (id: string) =>
    loadDailyBars({
      countBack: 1,
      instrument: { ...createStock(id), type: 'index' },
      isAdjusted: false,
    });
  const save = (id: string, source: NewBars['source'], checkedAt = Date.now()) => {
    listed.add(id);
    // Checked now and up to today, there is nothing new to ask for.
    saved.set(`${id}|false`, { bars: [toBar(20, 20), toBar(0, 30)], checkedAt, source });
  };

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('should take the place of what is saved of Yahoo once there is a broker', async () => {
    const fetch = answerAsBroker([10]);
    save('^70', 'yahoo');
    expect(await loadIndex('^70')).toEqual({
      bars: [toBar(10, 10)],
      isStandIn: false,
      source: 'fugle',
    });
    expect(saved.get('^70|false')).toMatchObject({ bars: [toBar(10, 10)], source: 'fugle' });
    const asked = fetch.mock.calls.length;
    await loadIndex('^70');
    expect(fetch).toHaveBeenCalledTimes(asked);
    expect(fetchYahooBars).not.toHaveBeenCalled();
  });

  it.each([
    ['^71', 'refuses', 429],
    ['^72', 'fails', 500],
    ['^73', 'has nothing', 404],
  ])(
    'should keep %s when the broker %s, and leave that alone for a while',
    async (id, _, status) => {
      const fetch = answerAsBroker([10], status);
      save(id, 'yahoo');
      const old = saved.get(`${id}|false`);
      for (let round = 0; round < 2; round += 1) {
        expect(await loadIndex(id)).toEqual({
          bars: [toBar(0, 30)],
          isStandIn: false,
          source: 'yahoo',
        });
      }
      expect(saved.get(`${id}|false`)).toBe(old);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it('should still get the new days from Yahoo while the broker fails', async () => {
    answerAsBroker([10], 500);
    listed.add('^74');
    saved.set('^74|false', { bars: [toBar(20, 20)], checkedAt: 0, source: 'yahoo' });
    expect(await loadIndex('^74')).toMatchObject({ bars: [toBar(10, 30)], source: 'yahoo' });
    expect(saved.get('^74|false')?.bars).toEqual(YAHOO_BARS);
  });

  it('should not give up what is of a broker for Yahoo when the key is gone', async () => {
    save('^75', 'fugle');
    expect(await loadIndex('^75')).toMatchObject({ bars: [toBar(0, 30)], source: 'fugle' });
    expect(saved.get('^75|false')?.source).toBe('fugle');
    expect(fetchYahooBars).not.toHaveBeenCalled();
  });

  it('should leave a stock with the source it is from', async () => {
    const fetch = answerAsBroker([10]);
    save('76', 'yahoo');
    expect(await load('76')).toMatchObject({ source: 'yahoo' });
    expect(fetch).not.toHaveBeenCalled();
    expect(fetchTaiwanPrices).not.toHaveBeenCalled();
  });
});

describe('loadDailyBars after an ex-dividend day', () => {
  const toDate = (daysAgo: number): string =>
    new Date(TODAY - daysAgo * DAY).toISOString().slice(0, 10);

  // Each stock starts from another day, as the answers of the exchange are kept by range.
  const save = (id: string, daysAgo: number, isAdjusted = true) => {
    listed.add(id);
    const bars = [toBar(daysAgo + 5, 21), toBar(daysAgo, 25)];
    saved.set(`${id}|${isAdjusted}`, { bars, checkedAt: 0, source: 'finmind' });
    return bars;
  };

  /** The stock closed at `closeBefore` on the day before. */
  const goEx = (id: string, daysAgo: number, closeBefore: number | null = 25) =>
    fetchExDays.mockResolvedValue(
      new Map([[id, [{ closeBefore, date: toDate(daysAgo), kind: 'dividend' }]]]),
    );

  /** Loads as if the wait between two questions to a source were over. */
  const loadLater = (id: string) => {
    const known = saved.get(`${id}|true`)!;
    saved.set(`${id}|true`, { ...known, checkedAt: 0 });
    return load(id, true);
  };

  it('should get the whole series again once the older prices have come down', async () => {
    save('30', 15);
    goEx('30', 14);
    const bars = [toBar(20, 20), toBar(15, 24), toBar(14, 24)];
    fetchTaiwanPrices.mockResolvedValue(bars);
    expect((await load('30', true)).bars).toEqual(bars);
    expect(saved.get('30|true')).toMatchObject({ bars, source: 'finmind' });
    expect(fetchTaiwanPrices.mock.calls).toEqual([['30', { from: undefined, isAdjusted: true }]]);
  });

  it('should only add the new days when it was another stock', async () => {
    const old = save('31', 16);
    fetchTaiwanPrices.mockResolvedValue(FINMIND_BARS.slice(2));
    goEx('30', 15);
    expect((await load('31', true)).bars).toEqual([...old, FINMIND_BARS[2]]);
    expect(fetchTaiwanPrices).toHaveBeenCalledWith('31', { from: toDate(15), isAdjusted: true });
  });

  it('should add nothing while the exchange cannot tell', async () => {
    const old = save('32', 17);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchExDays.mockRejectedValue(new Error('down'));
    expect((await load('32', true)).bars).toEqual(old);
    expect(fetchTaiwanPrices).not.toHaveBeenCalled();
  });

  it('should not ask the exchange about prices that are not adjusted', async () => {
    save('33', 18, false);
    await load('33');
    expect(fetchExDays).not.toHaveBeenCalled();
  });

  it('should stop after three answers with the older prices as they were, until got again', async () => {
    const old = save('34', 19);
    goEx('34', 18);
    const late = [...old, toBar(18, 24)];
    // Less than half a hundredth is rounding.
    late[1] = { ...late[1], close: 25.004 };
    fetchTaiwanPrices.mockResolvedValue(late);
    for (const isAwaitingAdjustment of [undefined, undefined, true, true]) {
      expect(await loadLater('34')).toEqual({
        bars: old,
        isAwaitingAdjustment,
        isStandIn: false,
        source: 'finmind',
      });
    }
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(3);
    // Between two questions it says so too.
    expect((await load('34', true)).isAwaitingAdjustment).toBe(true);

    env.FINMIND_TOKEN = 'paid';
    await refetchDailyBars(createStock('34'), true);
    expect(await load('34', true)).toEqual({ bars: late, isStandIn: false, source: 'finmind' });
  });

  it('should not count the answers from before the day itself is out', async () => {
    const old = save('35', 21);
    goEx('35', 20);
    fetchTaiwanPrices.mockResolvedValue(old);
    for (let count = 0; count < 5; count += 1) {
      const { bars, isAwaitingAdjustment } = await loadLater('35');
      expect(bars).toEqual(old);
      expect(isAwaitingAdjustment).toBeUndefined();
    }
    const bars = [toBar(26, 20), toBar(21, 24), toBar(20, 24)];
    fetchTaiwanPrices.mockResolvedValue(bars);
    expect((await loadLater('35')).bars).toEqual(bars);
  });

  it('should catch a day that the exchange listed after its bar was saved', async () => {
    const old = save('36', 22);
    fetchTaiwanPrices.mockResolvedValue([]);
    expect((await load('36', true)).bars).toEqual(old);
    expect(fetchExDays).toHaveBeenLastCalledWith('twse', {
      from: toDate(27),
      to: expect.any(String),
    });

    goEx('36', 22, 21);
    const bars = [toBar(27, 20), toBar(22, 25), toBar(21, 26)];
    fetchTaiwanPrices.mockResolvedValue(bars);
    expect((await loadLater('36')).bars).toEqual(bars);
    // From here on the older prices are right: new days are added, and nothing is counted.
    const added = toBar(20, 27);
    fetchTaiwanPrices.mockResolvedValue([...bars, added]);
    expect(await loadLater('36')).toEqual({
      bars: [...bars, added],
      isStandIn: false,
      source: 'finmind',
    });
  });

  it('should add nothing to a day listed late that the source has not worked in', async () => {
    listed.add('60');
    const old = [toBar(30, 21), toBar(29, 25), toBar(28, 24)];
    saved.set('60|true', { bars: old, checkedAt: 0, source: 'finmind' });
    goEx('60', 28);
    fetchTaiwanPrices.mockResolvedValue([...old, toBar(27, 26), toBar(26, 27)]);
    for (const isAwaitingAdjustment of [undefined, undefined, true, true]) {
      const answer = await loadLater('60');
      expect(answer.bars).toEqual(old);
      expect(answer.isAwaitingAdjustment).toBe(isAwaitingAdjustment);
    }
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(3);
  });

  it('should add the days after one that the source has worked in', async () => {
    listed.add('61');
    const old = [toBar(31, 20), toBar(30, 24), toBar(29, 24)];
    saved.set('61|true', { bars: old, checkedAt: 0, source: 'finmind' });
    goEx('61', 29);
    const all = [...old, toBar(28, 26)];
    fetchTaiwanPrices.mockResolvedValue(all);
    expect(await load('61', true)).toEqual({ bars: all, isStandIn: false, source: 'finmind' });
  });

  it('should add the day itself to prices saved after the source had worked it in', async () => {
    const old = save('62', 32);
    goEx('62', 31, 26);
    const all = [...old, toBar(31, 25)];
    fetchTaiwanPrices.mockResolvedValue(all);
    expect(await load('62', true)).toEqual({ bars: all, isStandIn: false, source: 'finmind' });
  });

  it('should take no other change for the dividend having been worked in', async () => {
    const old = save('63', 33);
    goEx('63', 32);
    fetchTaiwanPrices.mockResolvedValue([toBar(38, 20), toBar(33, 25), toBar(32, 24)]);
    expect((await load('63', true)).bars).toEqual(old);

    save('64', 34);
    goEx('64', 33, null);
    fetchTaiwanPrices.mockResolvedValue([toBar(39, 20), toBar(34, 24), toBar(33, 24)]);
    expect((await load('64', true)).bars).toEqual(
      old.map((bar) => ({ ...bar, time: bar.time - DAY })),
    );
  });

  it('should get the whole series again after a halt for a split', async () => {
    save('65', 47);
    const day: ExDay = { closeBefore: 25, date: toDate(36), kind: 'split' };
    fetchExDays.mockResolvedValue(new Map([['65', [day]]]));
    // It last traded eleven days before it came back.
    const bars = [toBar(52, 4.2), toBar(47, 5), toBar(36, 5.1)];
    fetchTaiwanPrices.mockResolvedValue(bars);
    expect((await load('65', true)).bars).toEqual(bars);
    expect(saved.get('65|true')).toMatchObject({ bars, source: 'finmind' });
  });

  it('should add nothing after a halt until the source has worked the reduction in', async () => {
    const old = save('66', 48);
    const day: ExDay = { closeBefore: 25, date: toDate(37), kind: 'capital_reduction' };
    fetchExDays.mockResolvedValue(new Map([['66', [day]]]));
    fetchTaiwanPrices.mockResolvedValue([...old, toBar(37, 60)]);
    expect((await load('66', true)).bars).toEqual(old);
  });

  it('should take the price before from whichever of two on one day says it', async () => {
    save('67', 49);
    const date = toDate(48);
    fetchExDays.mockResolvedValue(
      new Map([
        [
          '67',
          [
            { closeBefore: 25, date, kind: 'dividend' },
            { closeBefore: null, date, kind: 'capital_reduction' },
          ],
        ],
      ]),
    );
    const bars = [toBar(54, 20), toBar(49, 24), toBar(48, 24)];
    fetchTaiwanPrices.mockResolvedValue(bars);
    expect((await load('67', true)).bars).toEqual(bars);
  });

  it('should ask the exchange once when two charts open together', async () => {
    save('68', 53);
    save('69', 53);
    goEx('99', 52);
    fetchTaiwanPrices.mockResolvedValue([]);
    await Promise.all([load('68', true), load('69', true)]);
    expect(fetchExDays).toHaveBeenCalledTimes(1);
  });

  it('should ask again when the exchange had nothing, and keep what it had', async () => {
    save('37', 23);
    save('38', 23);
    save('39', 23);
    fetchTaiwanPrices.mockResolvedValue([]);
    await load('37', true);
    goEx('99', 23);
    await load('38', true);
    await load('39', true);
    expect(fetchExDays).toHaveBeenCalledTimes(2);
  });
});

describe('fillSavedBars', () => {
  it('should save what Yahoo stood in for once FinMind answers again', async () => {
    listed.add('8');
    runOut();
    await load('8');
    await expect(fillSavedBars(createStock('8'), false)).rejects.toBeInstanceOf(FinMindLimitError);

    fetchTaiwanPrices.mockResolvedValue(FINMIND_BARS);
    await fillSavedBars(createStock('8'), false);
    expect(saved.get('8|false')).toMatchObject({ bars: FINMIND_BARS, source: 'finmind' });
  });

  it('should leave out a stock taken off the watchlists', async () => {
    await fillSavedBars(createStock('9'), false);
    expect(fetchTaiwanPrices).not.toHaveBeenCalled();
  });

  it('should save adjusted bars of a source with a key', async () => {
    env.FINMIND_TOKEN = 'paid';
    listed.add('11');
    await fillSavedBars(createStock('11'), true);
    expect(saved.get('11|true')).toMatchObject({ bars: FINMIND_BARS, source: 'finmind' });
  });

  it('should never save adjusted bars of Yahoo', async () => {
    listed.add('12');
    await fillSavedBars(createStock('12'), true);
    env.FINMIND_TOKEN = 'paid';
    fetchTaiwanPrices.mockResolvedValue([]);
    await fillSavedBars(createStock('12'), true);
    expect(saved.size).toBe(0);

    const old: NewBars = { bars: YAHOO_BARS, checkedAt: 0, source: 'yahoo' };
    saved.set('12|true', old);
    await fillSavedBars(createStock('12'), true);
    expect(saved.get('12|true')).toBe(old);
    expect(fetchYahooBars).not.toHaveBeenCalled();
  });
});

describe('refetchDailyBars', () => {
  it('should replace what is saved, and leave it when that fails', async () => {
    listed.add('10');
    const old: NewBars = { bars: YAHOO_BARS, checkedAt: 0, source: 'yahoo' };
    saved.set('10|false', old);
    runOut();
    await expect(refetchDailyBars(createStock('10'), false)).rejects.toThrow();
    expect(saved.get('10|false')).toBe(old);

    fetchTaiwanPrices.mockResolvedValue(FINMIND_BARS);
    await refetchDailyBars(createStock('10'), false);
    expect(saved.get('10|false')).toMatchObject({ bars: FINMIND_BARS, source: 'finmind' });
  });
});

describe('loadDailyBars with a key', () => {
  const count = (id: string, countBack: number) =>
    loadDailyBars({ countBack, instrument: createStock(id), isAdjusted: true });

  it('should get the last year from a broker, and older ones once they are wanted', async () => {
    const fetch = answerAsBroker([700, 370, 350, 10]);
    listed.add('20');
    expect(await count('20', 2)).toMatchObject({ isStandIn: false, source: 'fugle' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await count('20', 4)).bars.map(({ close }) => close)).toEqual([700, 370, 350, 10]);
    expect(fetch).toHaveBeenCalledTimes(2);
    // Nothing older: asked once more, and not again after that.
    await count('20', 9);
    await count('20', 9);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetchYahooBars).not.toHaveBeenCalled();
  });

  it('should show Yahoo with the reason, unsaved, when the broker refuses', async () => {
    answerAsBroker([10], 429);
    listed.add('21');
    expect(await count('21', 2)).toMatchObject({
      isStandIn: true,
      reason: '富果已達額度上限',
      source: 'yahoo',
    });
    expect(saved.size).toBe(0);
  });

  it('should ask FinMind for adjusted prices again after a refusal that is not the plan', async () => {
    env.FINMIND_TOKEN = 'key';
    fetchTaiwanPrices.mockRejectedValueOnce(new FinMindBlockedError());
    expect(await count('24', 2)).toMatchObject({ isStandIn: true, source: 'yahoo' });
    expect(await count('24', 2)).toMatchObject({ isStandIn: false, source: 'finmind' });
  });

  it('should go on to the next source when the plan has no adjusted prices, and remember', async () => {
    env.FINMIND_TOKEN = 'free';
    fetchTaiwanPrices.mockRejectedValue(new FinMindPlanError('free level'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await count('22', 2)).toMatchObject({ isStandIn: false, source: 'yahoo' });
    expect(await count('23', 2)).toMatchObject({ source: 'yahoo' });
    expect(fetchTaiwanPrices).toHaveBeenCalledTimes(1);
  });
});
