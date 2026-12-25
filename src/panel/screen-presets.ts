import type { MetricId, Screen, ScreenRange } from '../market/screening.ts';

const atLeast = (metric: MetricId, min: number): ScreenRange => ({ max: null, metric, min });
const atMost = (metric: MetricId, max: number): ScreenRange => ({ max, metric, min: null });
const exactly = (metric: MetricId, value: number): ScreenRange => ({
  max: value,
  metric,
  min: value,
});

const createPreset = (name: string, ranges: ScreenRange[]): Screen => ({
  conditions: { industry: null, ranges },
  id: `preset:${name}`,
  name,
});

/** Common ways to pick stocks. Each leaves out those that hardly trade. */
export const PRESETS: Screen[] = [
  createPreset('外資連買', [atLeast('foreignStreak', 3), atLeast('volume', 1000)]),
  createPreset('投信連買', [atLeast('trustStreak', 3), atLeast('volume', 500)]),
  createPreset('外資投信同買', [
    atLeast('foreignStreak', 1),
    atLeast('trustStreak', 1),
    atLeast('volume', 1000),
  ]),
  createPreset('均線多頭排列', [exactly('averages', 1), atLeast('volume', 1000)]),
  createPreset('KD 低檔黃金交叉', [
    exactly('kdCross', 1),
    atMost('k', 40),
    atLeast('volume', 1000),
  ]),
  createPreset('MACD 黃金交叉', [exactly('macdCross', 1), atLeast('volume', 1000)]),
  createPreset('帶量創 60 日新高', [
    atLeast('newHigh', 60),
    atLeast('volumeRatio', 1.5),
    atLeast('volume', 1000),
  ]),
  createPreset('RSI 超賣', [atMost('rsi', 30), atLeast('volume', 1000)]),
  createPreset('高殖利率低本益比', [
    atLeast('dividendYield', 5),
    atMost('peRatio', 15),
    atLeast('volume', 500),
  ]),
  createPreset('營收成長', [
    atLeast('revenueYear', 20),
    atLeast('revenueCumulative', 20),
    atLeast('volume', 500),
  ]),
];
