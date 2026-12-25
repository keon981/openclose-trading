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

interface LoadedDays<Day> {
  days: Day[];
  loadedAt: number;
}

/** What to load, or what to say when there is nothing to. */
export type DaysSource = { key: string } | { note: string };

/** The day's reports come out one after another through the evening. */
const STALE_AFTER = 10 * 60_000;

const writeNote = (
  text: string,
  position: IndicatorTablePosition = 'middle-center',
): IndicatorTableDrawing => ({
  cells: [{ column: 0, row: 0, text }],
  columns: 1,
  kind: 'table',
  position,
  rows: 1,
});

/** An indicator of what is only known day by day, which it loads by itself. */
export abstract class DailyIndicator<Day extends { date: string }> extends IndicatorBase {
  private readonly hosts = new Set<IndicatorPluginHost>();
  private readonly loaded = new Map<string, LoadedDays<Day>>();
  private readonly loading = new Map<string, Set<IndicatorConfig>>();

  connect(host: IndicatorPluginHost): () => void {
    this.hosts.add(host);
    return () => this.hosts.delete(host);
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
    const days = this.readDays(source.key, config);
    if (!days) {
      return { ...empty, pending: true };
    }
    if (days.length === 0) {
      return { ...empty, drawings: [writeNote('還沒有資料')] };
    }

    const calendar = {
      timeZone: config.exchangeTimeZone ?? 'Asia/Taipei',
      type: config.symbol.type,
    };
    const groups = groupDays(days, config.interval);
    const series = bars.map(({ time }) => {
      const date = isIntraday(config.interval) ? getTradingDate(time, calendar) : time;
      const group = groups.get(date);
      const point = group ? this.readPoint(group, config) : null;
      if (point) {
        values.set(time, point);
      }
      return point;
    });
    return { drawings: [writeNote(this.describe(config), 'top-center')], series, values };
  }

  /** Which figures it shows: the chart's legend only names the kind of indicator. */
  protected abstract describe(config: IndicatorConfig): string;

  protected abstract fetchDays(key: string): Promise<Day[]>;

  protected abstract findSource(config: IndicatorConfig): DaysSource;

  /** What a bar shows of the days it covers, which come in order and are at least one. */
  protected abstract readPoint(days: Day[], config: IndicatorConfig): IndicatorValue | null;

  private readDays(key: string, config: IndicatorConfig): Day[] | undefined {
    const known = this.loaded.get(key);
    if (known && Date.now() - known.loadedAt < STALE_AFTER) {
      return known.days;
    }
    const waiting = this.loading.get(key);
    if (waiting) {
      waiting.add(config);
    } else {
      this.loading.set(key, new Set([config]));
      void this.loadDays(key);
    }
    return known?.days;
  }

  private async loadDays(key: string): Promise<void> {
    let days = this.loaded.get(key)?.days ?? [];
    try {
      days = await this.fetchDays(key);
    } catch (error) {
      console.error(`The days of ${key} failed:`, error);
    }
    this.loaded.set(key, { days, loadedAt: Date.now() });
    const waiting = this.loading.get(key) ?? [];
    this.loading.delete(key);
    for (const config of waiting) {
      for (const host of this.hosts) {
        host.recompute(config);
      }
    }
  }
}
