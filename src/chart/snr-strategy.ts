import { COMMON_INPUTS, DIRECTIONS, planTrades } from './classic-strategies.ts';
import { createSnrIndicator } from './snr-indicator.ts';
import { showStatus } from './strategy-status.ts';

/** The SNR indicator with a strategy on it: what it marks as a breakout is bought, a breakdown sold. */
export const SNR_STRATEGY = showStatus({
  id: 'snr-strategy',
  indicator: createSnrIndicator,
  inputs: {
    ...COMMON_INPUTS,
    direction: { ...COMMON_INPUTS.direction, default: DIRECTIONS.long },
  },
  name: 'SNR 撐壓 Pro 策略（突破買進、跌破賣出）',
  plan(bars, inputs, _config, shown) {
    const findSignals = (signal: string): boolean[] =>
      bars.map((_bar, index) => shown?.series?.[index]?.[signal] === 1);
    return planTrades(
      bars,
      { long: findSignals('breakUp'), short: findSignals('breakDown') },
      inputs,
    );
  },
  shortName: 'SNR 撐壓 Pro 策略',
});
