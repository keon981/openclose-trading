import type { Backtest } from '../market/backtest.ts';

/** What a strategy on the chart did over the bars loaded. */
export interface StrategyResult {
  backtest: Backtest;
  bars: number;
  capital: number;
  currency: string;
  from: number;
  instanceId: string;
  lastClose: number;
  name: string;
  symbol: string;
  timeframe: string;
  timeZone: string;
  to: number;
}

type Results = ReadonlyMap<string, StrategyResult>;

/** Takes the results from the strategies on the chart to the panel that shows them. */
export class BacktestStore {
  private readonly listeners = new Set<() => void>();
  private results: Results = new Map();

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

  private change(results: Results): void {
    this.results = results;
    this.listeners.forEach((listener) => listener());
  }
}
