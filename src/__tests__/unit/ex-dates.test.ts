import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fetchExDays } from '../../market/ex-dates.ts';

const RANGE = { from: '2026-12-01', to: '2026-12-24' };

const answer = (body: unknown) => {
  const fetch = vi.fn<(url: string) => Promise<Response>>(async () => Response.json(body));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

it('should read the English table of the TWSE', async () => {
  const fetch = answer({
    data: [
      ['2026/12/03', '1437', '30.05'],
      ['2026/12/04', '2345', '1,720.00'],
    ],
    fields: ['Date', 'Security Code', 'Closing Price before Ex-right/Ex-dividend'],
    stat: 'OK',
  });
  expect(await fetchExDays('twse', RANGE)).toEqual(
    new Map([
      ['1437', [{ closeBefore: 30.05, date: '2026-12-03' }]],
      ['2345', [{ closeBefore: 1720, date: '2026-12-04' }]],
    ]),
  );
  expect(fetch.mock.calls[0][0]).toBe(
    'https://www.twse.com.tw/rwd/en/exRight/TWT49U?startDate=20261201&endDate=20261224&response=json',
  );
});

it('should take the English word for nothing found as no stocks', async () => {
  answer({ stat: 'Data Not Found!' });
  expect(await fetchExDays('twse', RANGE)).toEqual(new Map());
});

it('should go on reading the Chinese table of the TPEx', async () => {
  answer({
    stat: 'ok',
    tables: [
      {
        data: [['115/12/01', '4735', '豪展', '34.35']],
        fields: ['除權息日期', '代號', '名稱', '除權息前收盤價'],
      },
    ],
  });
  expect(await fetchExDays('tpex', RANGE)).toEqual(
    new Map([['4735', [{ closeBefore: 34.35, date: '2026-12-01' }]]]),
  );
});

it('should not take a table with other columns for one without stocks', async () => {
  answer({ data: [['115年12月01日', '1437']], fields: ['資料日期', '股票代號'], stat: 'OK' });
  await expect(fetchExDays('twse', RANGE)).rejects.toThrow('No table has the columns');
});
