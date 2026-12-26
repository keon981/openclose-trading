import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  classifyTaiwanInstrument,
  fetchTaiwanInstruments,
  TAIEX,
  TPEX_INDEX,
} from '../../market/catalog.ts';
import { TAIWAN_FUTURES } from '../../market/taiwan-futures.ts';

const { where } = vi.hoisted(() => ({ where: vi.fn<(ids: string[]) => Promise<object[]>>() }));
vi.mock('void/db', () => ({
  db: { select: () => ({ from: () => ({ where }) }) },
  inArray: (_column: unknown, ids: string[]) => ids,
}));
vi.mock('../../../db/schema.ts', () => ({ instrument: {} }));

const { hasInstruments } = await import('../../server/catalog.ts');

describe('classifyTaiwanInstrument', () => {
  // Codes the exchanges listed on 2026-12-24, and 02001R, which only their coding rules know.
  it.each([
    ['bond_etf', ['00679B', '00687C', '00981D']],
    ['etn', ['020000', '020041', '02001L', '02001R']],
    ['reit', ['01001T', '01010T']],
    ['etf', ['0050', '0056', '00878', '006208', '009800', '00981A', '00981T', '00631L', '00625K']],
    ['tdr', ['9103', '9136', '910322', '911868', '912000']],
    ['preferred', ['1101B', '2881A', '2887Z1', '8349A']],
    ['stock', ['1101', '2330', '6488', '8069', '9904', '9958']],
  ])('should tell a %s by its code', (type, ids) => {
    expect(ids.map((id) => [id, classifyTaiwanInstrument(id)])).toEqual(
      ids.map((id) => [id, type]),
    );
  });
});

describe('fetchTaiwanInstruments', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string) =>
      Response.json(
        url.includes('twse')
          ? [{ Code: '2881A', Name: '富邦特 ' }]
          : [{ CompanyName: '國泰20年美債+櫃U', SecuritiesCompanyCode: '00687C' }],
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('should add both indices to the lists, and tell what each security is', async () => {
    const instruments = await fetchTaiwanInstruments();
    expect(
      instruments.map(({ exchange, id, name, sourceSymbol, type }) => [
        id,
        name,
        exchange,
        sourceSymbol,
        type,
      ]),
    ).toEqual([
      ['^TWII', '加權指數', 'TWSE', '^TWII', 'index'],
      ['^TWOII', '櫃買指數', 'TPEx', '^TWOII', 'index'],
      ['2881A', '富邦特', 'TWSE', '2881A.TW', 'preferred'],
      ['00687C', '國泰20年美債+櫃U', 'TPEx', '00687C.TWO', 'bond_etf'],
    ]);
  });
});

describe('hasInstruments', () => {
  it('should want the lists again where an older version left out an index', async () => {
    const stored = [TAIEX, TPEX_INDEX, ...TAIWAN_FUTURES];
    where.mockImplementation(async (ids) => stored.filter(({ id }) => ids.includes(id)));
    expect(await hasInstruments()).toBe(true);
    stored.splice(1, 1);
    expect(await hasInstruments()).toBe(false);
  });
});
