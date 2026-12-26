import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fetchExDays } from '../../market/ex-dates.ts';

const RANGE = { from: '2026-12-01', to: '2026-12-24' };
const NOTHING = { data: [], fields: [], stat: 'OK' };
const DIVIDENDS = {
  data: [
    ['2026/12/03', '1437', '30.05'],
    ['2026/12/04', '2345', '1,720.00'],
  ],
  fields: ['Date', 'Security Code', 'Closing Price before Ex-right/Ex-dividend'],
  stat: 'OK',
};
const HALT_FIELDS = ['恢復買賣日期', '股票代號', '名稱', '停止買賣前收盤價格'];
const TPEX_HALT_FIELDS = ['恢復買賣日期', '證券代號', '證券名稱', '最後交易日之收盤價格'];

const wait = vi.fn(async () => undefined);

/** Answers each report by the last part of its path, and with nothing for the rest. */
const answer = (bodies: Record<string, unknown>) => {
  const fetch = vi.fn<(url: string) => Promise<Response>>(async (url) => {
    const name = new URL(url).pathname.split('/').at(-1) ?? '';
    return Response.json(bodies[name] ?? NOTHING);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
  wait.mockReset();
});

it('should put the four reports of the TWSE together', async () => {
  const fetch = answer({
    TWT49U: DIVIDENDS,
    TWTAUU: { data: [['115/12/07', '1414', '東和', '17.45']], fields: HALT_FIELDS, stat: 'OK' },
    TWTB8U: { data: [['115/12/08', '6949', '沛爾', '1,490.00']], fields: HALT_FIELDS, stat: 'OK' },
    TWTCAU: {
      data: [['115/12/09', '00674R', '反1', '反分割', '5.18']],
      fields: ['恢復買賣日期', 'ETF代號', '名稱', '分割(反分割)', '停止買賣前收盤價格'],
      stat: 'OK',
    },
  });
  expect(await fetchExDays('twse', RANGE, wait)).toEqual(
    new Map([
      ['1437', [{ closeBefore: 30.05, date: '2026-12-03', kind: 'dividend' }]],
      ['2345', [{ closeBefore: 1720, date: '2026-12-04', kind: 'dividend' }]],
      ['1414', [{ closeBefore: 17.45, date: '2026-12-07', kind: 'capital_reduction' }]],
      ['6949', [{ closeBefore: 1490, date: '2026-12-08', kind: 'par_change' }]],
      ['00674R', [{ closeBefore: 5.18, date: '2026-12-09', kind: 'split' }]],
    ]),
  );
  const query = 'startDate=20261201&endDate=20261224&response=json';
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    `https://www.twse.com.tw/rwd/en/exRight/TWT49U?${query}`,
    `https://www.twse.com.tw/rwd/zh/reducation/TWTAUU?${query}`,
    `https://www.twse.com.tw/rwd/zh/change/TWTB8U?${query}`,
    `https://www.twse.com.tw/rwd/zh/split/TWTCAU?${query}`,
  ]);
});

it('should put the four reports of the TPEx together', async () => {
  const table = (fields: string[], ...data: string[][]) => ({
    stat: 'ok',
    tables: [{ data, fields }],
  });
  const fetch = answer({
    etfSplitRslt: table(TPEX_HALT_FIELDS, ['1151204', '00888', 'ETF', '40.00']),
    exDailyQ: table(
      ['除權息日期', '代號', '名稱', '除權息前收盤價'],
      ['115/12/01', '4735', '豪展', '34.35'],
    ),
    pvChgRslt: table(TPEX_HALT_FIELDS, ['1151203', '8932', '智通*           ', '199.50']),
    revivt: table(
      ['恢復買賣日期', '股票代號', '名稱', '最後交易日之收盤價格'],
      ['1151202', '3152', '璟德', '208.00'],
    ),
  });
  expect(await fetchExDays('tpex', RANGE, wait)).toEqual(
    new Map([
      ['4735', [{ closeBefore: 34.35, date: '2026-12-01', kind: 'dividend' }]],
      ['3152', [{ closeBefore: 208, date: '2026-12-02', kind: 'capital_reduction' }]],
      ['8932', [{ closeBefore: 199.5, date: '2026-12-03', kind: 'par_change' }]],
      ['00888', [{ closeBefore: 40, date: '2026-12-04', kind: 'split' }]],
    ]),
  );
  const query = 'startDate=2026/12/01&endDate=2026/12/24&response=json';
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(
    ['exDailyQ', 'revivt', 'pvChgRslt', 'etfSplitRslt'].map(
      (name) => `https://www.tpex.org.tw/www/zh-tw/bulletin/${name}?${query}`,
    ),
  );
});

it('should keep both of two on one day', async () => {
  answer({
    TWT49U: DIVIDENDS,
    TWTAUU: { data: [['115/12/03', '1437', '勤益控', '30.05']], fields: HALT_FIELDS, stat: 'OK' },
  });
  expect((await fetchExDays('twse', RANGE, wait)).get('1437')).toEqual([
    { closeBefore: 30.05, date: '2026-12-03', kind: 'dividend' },
    { closeBefore: 30.05, date: '2026-12-03', kind: 'capital_reduction' },
  ]);
});

it('should ask for one report at a time, with a wait between two', async () => {
  const steps: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    steps.push(`ask ${new URL(url).pathname.split('/').at(-1)}`);
    await Promise.resolve();
    steps.push('answered');
    return Response.json(NOTHING);
  });
  wait.mockImplementation(async () => {
    steps.push('wait');
  });
  await fetchExDays('twse', RANGE, wait);
  expect(steps).toEqual([
    'ask TWT49U',
    'answered',
    'wait',
    'ask TWTAUU',
    'answered',
    'wait',
    'ask TWTB8U',
    'answered',
    'wait',
    'ask TWTCAU',
    'answered',
  ]);
});

it('should take the words for nothing found as no stocks', async () => {
  answer({
    TWT49U: { stat: 'Data Not Found!' },
    TWTAUU: { stat: '很抱歉，沒有符合條件的資料!' },
  });
  expect(await fetchExDays('twse', RANGE, wait)).toEqual(new Map());
});

it.each(['TWT49U', 'TWTAUU', 'TWTB8U', 'TWTCAU'])(
  'should fail as a whole when %s has other columns or does not answer',
  async (name) => {
    const changed = { data: [['115年12月01日', '1437']], fields: ['資料日期', '代碼'], stat: 'OK' };
    answer({ TWT49U: DIVIDENDS, [name]: changed });
    await expect(fetchExDays('twse', RANGE, wait)).rejects.toThrow('No table has the columns');

    vi.stubGlobal('fetch', async (url: string) =>
      url.includes(name) ? new Response('', { status: 503 }) : Response.json(NOTHING),
    );
    await expect(fetchExDays('twse', RANGE, wait)).rejects.toThrow('answered 503');
  },
);
