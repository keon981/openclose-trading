interface Entry<Value> {
  expiresAt: number;
  value: Value;
}

type Remember<Value> = (
  key: string,
  /** One that depends on the answer keeps it for no time at all with 0. */
  ttl: number | ((value: Value) => number),
  load: () => Promise<Value>,
) => Promise<Value>;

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
    const lasts = typeof ttl === 'number' ? ttl : ttl(value);
    if (lasts === 0) {
      return value;
    }
    for (const [stale, { expiresAt }] of entries) {
      if (expiresAt <= now) {
        entries.delete(stale);
      }
    }
    if (entries.size >= maxEntries) {
      const [oldest] = entries.keys();
      entries.delete(oldest);
    }
    entries.set(key, { expiresAt: now + lasts, value });
    return value;
  };
};
