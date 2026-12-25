import type { DataSeries, DefinedIndicatorInput, IndicatorConfig } from '@tradecanvas/chart';
import {
  CHIP_INVESTORS,
  findInvestor,
  getNet,
  listStreaks,
  type ChipDay,
} from '../market/chips.ts';
import { fetchChipDays, findChipSource } from './chip-indicators.ts';
import { COMMON_INPUTS, planTrades } from './classic-strategies.ts';
import { getBarDate, writeNote } from './daily-indicator.ts';
import { DayLoader } from './day-loader.ts';
import type { StrategyDefinition } from './strategy-indicator.ts';

const INPUTS = {
  buyDays: { default: 3, kind: 'int', label: '連買幾天就做多', min: 1 },
  sellDays: { default: 3, kind: 'int', label: '連賣幾天就做空', min: 1 },
  investor: { default: '外資', label: '對象', options: CHIP_INVESTORS.map(({ name }) => name) },
  ...COMMON_INPUTS,
} satisfies Record<string, DefinedIndicatorInput>;

const loader = new DayLoader(fetchChipDays);

/** How many of the days had their figures out when each bar opened: a day's come out after it. */
const countKnownDays = (bars: DataSeries, days: ChipDay[], config: IndicatorConfig): number[] => {
  let count = 0;
  return bars.map(({ time }) => {
    const date = getBarDate(time, config);
    while (count < days.length && Date.parse(days[count].date) < date) {
      count += 1;
    }
    return count;
  });
};

/** The bars before whose next one opens a streak got as long as `length`, and still lasts. */
const findStreaks = (streaks: number[], known: number[], length: number): boolean[] =>
  known.map((before, index) => {
    const after = known.at(index + 1) ?? streaks.length;
    const extra = after > 0 ? streaks[after - 1] - length : -1;
    return extra >= 0 && after - extra > before;
  });

/** Goes along with an institution that keeps on buying a Taiwan stock, or selling it. */
export const CHIP_STRATEGY: StrategyDefinition<typeof INPUTS> = {
  connect: (host) => loader.connect(host),
  id: 'institution-strategy',
  inputs: INPUTS,
  name: '法人連買連賣策略',
  plan(bars, inputs, config) {
    const source = findChipSource(config);
    if ('note' in source) {
      const { note } = source;
      return { decide: () => undefined, draw: () => [writeNote(note)], note };
    }
    const days = loader.read(source.key, config);
    if (!days) {
      return null;
    }
    const { buyDays, investor, sellDays } = inputs;
    const bought = listStreaks(days.map((day) => getNet(day, findInvestor(investor))));
    const sold = bought.map((streak) => -streak);
    const known = countKnownDays(bars, days, config);
    const start = days.at(0)?.date.replaceAll('-', '/');
    return {
      ...planTrades(
        bars,
        { long: findStreaks(bought, known, buyDays), short: findStreaks(sold, known, sellDays) },
        inputs,
      ),
      note: start ? `${investor}買賣超從 ${start} 起` : '還沒有籌碼資料',
    };
  },
  shortName: '法人連買連賣',
};
