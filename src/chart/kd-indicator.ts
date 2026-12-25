import { defineIndicator, type IndicatorPlugin } from '@tradecanvas/chart';
import { calculateKd } from '../market/kd.ts';

export const kdIndicator: IndicatorPlugin = defineIndicator({
  calculate: ({ bars, inputs }) => ({ ...calculateKd(bars, inputs) }),
  category: 'oscillators',
  id: 'kd',
  inputs: {
    period: { default: 9, kind: 'int', label: 'RSV 天數', min: 1 },
    kSmoothing: { default: 3, kind: 'int', label: 'K 平滑', min: 1 },
    dSmoothing: { default: 3, kind: 'int', label: 'D 平滑', min: 1 },
  },
  levels: [20, 80],
  name: 'KD 隨機指標（台灣算法）',
  placement: 'panel',
  plots: [
    { color: 0, key: 'k', title: 'K' },
    { color: 1, key: 'd', title: 'D' },
  ],
  scale: { max: 100, min: 0 },
  shortName: 'KD',
});
