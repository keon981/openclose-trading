import { CHIP_STRATEGY } from './chip-strategy.ts';
import { CLASSIC_STRATEGIES } from './classic-strategies.ts';
import type { StrategyDefinition } from './strategy-indicator.ts';
import { X48_STRATEGY } from './x48-strategy.ts';

export const STRATEGIES: StrategyDefinition[] = [
  X48_STRATEGY,
  ...CLASSIC_STRATEGIES,
  CHIP_STRATEGY,
];
