import type { Backtest } from '../market/backtest.ts';

/** What a strategy on the chart did over its period. */
export interface StrategyResult {
  /** Its bars are counted from the start of the period. */
  backtest: Backtest;
  /** In the period. */
  bars: number;
  /** On the chart before the period. */
  barsBefore: number;
  capital: number;
  currency: string;
  firstOpen: number;
  /** The first bar of the period, unless there is none in it. */
  from?: number;
  /** Whether its prices fall as dividends are paid out, unless the chart adjusts them. */
  hasDividends: boolean;
  /** Whether a first day is set. Without one the period is whatever the chart has loaded. */
  hasStart: boolean;
  instanceId: string;
  lastClose: number;
  name: string;
  /** What to know about the results. */
  note?: string;
  symbol: string;
  timeframe: string;
  timeZone: string;
  to?: number;
}

type Results = ReadonlyMap<string, StrategyResult>;

/** Takes the results from the strategies on the chart to the panel that shows them. */
export class BacktestStore {
  private readonly listeners = new Set<() => void>();
  private isLoading = false;
  private results: Results = new Map();

  /** Whether older bars are on their way, and other results with them. */
  readonly getIsLoading = (): boolean => this.isLoading;

  readonly getSnapshot = (): Results => this.results;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  publish(result: StrategyResult): void {
    this.change(new Map(this.results).set(result.instanceId, result));
  }

  remove(instanceId: string): void {
    const rest = new Map(this.results);
    if (rest.delete(instanceId)) {
      this.change(rest);
    }
  }

  setLoading(isLoading: boolean): void {
    this.isLoading = isLoading;
    this.notify();
  }

  private change(results: Results): void {
    this.results = results;
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}
