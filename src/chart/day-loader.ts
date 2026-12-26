import type { IndicatorConfig, IndicatorPluginHost } from '@tradecanvas/chart';

interface LoadedDays<Day> {
  days: Day[];
  /** When to ask for them again. */
  staleAt: number;
}

/** The day's reports come out one after another through the evening. */
const STALE_AFTER = 10 * 60_000;
/** After a failure. Each answer has the indicators read again, so asking at once would never end. */
const RETRY_AFTER = 30_000;

/** Gets an indicator what is only known day by day, and has it calculated again once that is in. */
export class DayLoader<Day> {
  private readonly hosts = new Set<IndicatorPluginHost>();
  private readonly loaded = new Map<string, LoadedDays<Day>>();
  private readonly loading = new Map<string, Set<IndicatorConfig>>();
  /** Who read each key last, by instance. */
  private readonly readers = new Map<string, Map<string, IndicatorConfig>>();

  constructor(private readonly fetchDays: (key: string) => Promise<Day[]>) {}

  connect(host: IndicatorPluginHost): () => void {
    this.hosts.add(host);
    return () => this.hosts.delete(host);
  }

  /** The days known by a key; undefined until the first ones are in. */
  read(key: string, config: IndicatorConfig): Day[] | undefined {
    const readers = this.readers.get(key) ?? new Map<string, IndicatorConfig>();
    this.readers.set(key, readers.set(config.instanceId, config));
    const known = this.loaded.get(key);
    if (known && Date.now() < known.staleAt) {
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

  /** Loads a key again that was read before, for whatever shows it. */
  reload(key: string): void {
    const readers = this.readers.get(key);
    if (readers && !this.loading.has(key)) {
      this.loading.set(key, new Set(readers.values()));
      void this.load(key);
    }
  }

  private async load(key: string): Promise<void> {
    try {
      const days = await this.fetchDays(key);
      this.loaded.set(key, { days, staleAt: Date.now() + STALE_AFTER });
    } catch (error) {
      console.error(`The days of ${key} failed:`, error);
      const days = this.loaded.get(key)?.days ?? [];
      this.loaded.set(key, { days, staleAt: Date.now() + RETRY_AFTER });
    }
    const waiting = this.loading.get(key) ?? [];
    this.loading.delete(key);
    for (const config of waiting) {
      for (const host of this.hosts) {
        host.recompute(config);
      }
    }
  }
}
