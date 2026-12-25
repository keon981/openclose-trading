import { CHIP_STRATEGY } from './chip-strategy.ts';
import { CLASSIC_STRATEGIES } from './classic-strategies.ts';
import { SNR_STRATEGY } from './snr-strategy.ts';
import type { ShownStrategy } from './strategy-status.ts';
import { X48_STRATEGY } from './x48-strategy.ts';

export const STRATEGIES: ShownStrategy[] = [
  X48_STRATEGY,
  SNR_STRATEGY,
  ...CLASSIC_STRATEGIES,
  CHIP_STRATEGY,
];
