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
  /** What each instance read last. */
  private readonly readers = new Map<string, { config: IndicatorConfig; key: string }>();
  /** To load once more after the load under way, which may have asked too early. */
  private readonly reloading = new Set<string>();

  constructor(private readonly fetchDays: (key: string) => Promise<Day[]>) {}

  connect(host: IndicatorPluginHost): () => void {
    this.hosts.add(host);
    return () => this.hosts.delete(host);
  }

  /** The days known by a key; undefined until the first ones are in. */
  read(key: string, config: IndicatorConfig): Day[] | undefined {
    this.readers.set(config.instanceId, { config, key });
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

  /** Loads a key again for whatever shows it, or forgets it so that the next to read it does. */
  reload(key: string): void {
    if (this.loading.has(key)) {
      this.reloading.add(key);
      return;
    }
    const readers = [...this.readers.values()].filter((reader) => reader.key === key);
    if (readers.length === 0) {
      this.loaded.delete(key);
      return;
    }
    this.loading.set(key, new Set(readers.map(({ config }) => config)));
    void this.load(key);
  }

  /** Lets go of an instance that is gone. */
  release(instanceId: string): void {
    this.readers.delete(instanceId);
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
    if (this.reloading.delete(key)) {
      this.reload(key);
    }
  }
}
