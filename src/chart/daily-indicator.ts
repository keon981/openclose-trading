import {
  IndicatorBase,
  IndicatorValueMap,
  type DataSeries,
  type IndicatorConfig,
  type IndicatorOutput,
  type IndicatorPluginHost,
  type IndicatorTableDrawing,
  type IndicatorTablePosition,
  type IndicatorValue,
} from '@tradecanvas/chart';
import { groupDays, isIntraday } from '../market/bars.ts';
import { getTradingDate } from '../market/sessions.ts';
import type { DayLoader } from './day-loader.ts';

/** What to load, or what to say when there is nothing to. */
export type DaysSource = { key: string } | { note: string };

export const writeNote = (
  text: string,
  position: IndicatorTablePosition = 'middle-center',
): IndicatorTableDrawing => ({
  cells: [{ column: 0, row: 0, text }],
  columns: 1,
  kind: 'table',
  position,
  rows: 1,
});

/** The date of the bar that starts at `time`, or the first one of its week or month. */
export const getBarDate = (
  time: number,
  { exchangeTimeZone = 'Asia/Taipei', interval, symbol }: IndicatorConfig,
): number =>
  isIntraday(interval)
    ? getTradingDate(time, { timeZone: exchangeTimeZone, type: symbol?.type })
    : time;

/** An indicator of what is only known day by day, which it loads by itself. */
export abstract class DailyIndicator<Day extends { date: string }> extends IndicatorBase {
  protected abstract readonly loader: DayLoader<Day>;

  connect(host: IndicatorPluginHost): () => void {
    return this.loader.connect(host);
  }

  override calculate(bars: DataSeries, config: IndicatorConfig): IndicatorOutput {
    const values = new IndicatorValueMap();
    const empty = { series: bars.map(() => null), values };
    if (!config.symbol?.symbol) {
      return { ...empty, pending: true };
    }
    const source = this.findSource(config);
    if ('note' in source) {
      return { ...empty, drawings: [writeNote(source.note)] };
    }
    const days = this.loader.read(source.key, config);
    if (!days) {
      return { ...empty, pending: true };
    }
    if (days.length === 0) {
      return { ...empty, drawings: [writeNote('還沒有資料')] };
    }

    const groups = groupDays(days, config.interval);
    const series = bars.map(({ time }) => {
      const covered = groups.get(getBarDate(time, config));
      const point = covered ? this.readPoint(covered, config) : null;
      if (point) {
        values.set(time, point);
      }
      return point;
    });
    return { drawings: [writeNote(this.describe(config), 'top-center')], series, values };
  }

  release({ instanceId }: IndicatorConfig): void {
    this.loader.release(instanceId);
  }

  /** Which figures it shows: the chart's legend only names the kind of indicator. */
  protected abstract describe(config: IndicatorConfig): string;

  protected abstract findSource(config: IndicatorConfig): DaysSource;

  /** What a bar shows of the days it covers, which come in order and are at least one. */
  protected abstract readPoint(days: Day[], config: IndicatorConfig): IndicatorValue | null;
}
