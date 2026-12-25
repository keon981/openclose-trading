import type { IndicatorConfig, IndicatorPluginHost } from '@tradecanvas/chart';

interface LoadedDays<Day> {
  days: Day[];
  loadedAt: number;
}

/** The day's reports come out one after another through the evening. */
const STALE_AFTER = 10 * 60_000;

/** Gets an indicator what is only known day by day, and has it calculated again once that is in. */
export class DayLoader<Day> {
  private readonly hosts = new Set<IndicatorPluginHost>();
  private readonly loaded = new Map<string, LoadedDays<Day>>();
  private readonly loading = new Map<string, Set<IndicatorConfig>>();

  constructor(private readonly fetchDays: (key: string) => Promise<Day[]>) {}

  connect(host: IndicatorPluginHost): () => void {
    this.hosts.add(host);
    return () => this.hosts.delete(host);
  }

  /** The days known by a key; undefined until the first ones are in. */
  read(key: string, config: IndicatorConfig): Day[] | undefined {
    const known = this.loaded.get(key);
    if (known && Date.now() - known.loadedAt < STALE_AFTER) {
      return known.days;
    }
    const waiting = this.loading.get(key);
    if (waiting) {
      waiting.add(config);
    } else {
      this.loading.set(key, new Set([config]));
      void this.load(key);
    }
    return known?.days;
  }

  private async load(key: string): Promise<void> {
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
