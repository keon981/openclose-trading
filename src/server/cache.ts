interface Entry<Value> {
  expiresAt: number;
  value: Value;
}

type Remember<Value> = (key: string, ttl: number, load: () => Promise<Value>) => Promise<Value>;

/** Keeps up to `maxEntries` answers in memory, each for the time it is asked to. */
export const createCache = <Value>(maxEntries: number): Remember<Value> => {
  const entries = new Map<string, Entry<Value>>();

  return async (key, ttl, load) => {
    const known = entries.get(key);
    if (known && known.expiresAt > Date.now()) {
      return known.value;
    }
    const value = await load();
    const now = Date.now();
    for (const [stale, { expiresAt }] of entries) {
      if (expiresAt <= now) {
        entries.delete(stale);
      }
    }
    if (entries.size >= maxEntries) {
      const [oldest] = entries.keys();
      entries.delete(oldest);
    }
    entries.set(key, { expiresAt: now + ttl, value });
    return value;
  };
};
