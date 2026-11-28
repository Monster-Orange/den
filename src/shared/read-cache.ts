
let ttlMs = 0;
const entries = new Map<string, { at: number; value: unknown }>();
const stale = new Map<string, { at: number; value: unknown }>();
const refreshing = new Set<string>();

export function enableReadCache(ms: number): void {
  ttlMs = ms;
}

export function clearReadCache(): void {
  entries.clear();
  for (const e of stale.values()) e.at = 0;
}

function copy<T>(v: T): T {
  return v !== null && typeof v === "object" ? structuredClone(v) : v;
}

export function cachedRead<T>(key: string, load: () => T): T {
  if (ttlMs <= 0) return load();
  const hit = entries.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return copy(hit.value as T);
  const value = load();
  entries.set(key, { at: Date.now(), value });
  return copy(value);
}

export function cachedReadStale<T>(
  key: string,
  maxAgeMs: number,
  load: () => T,
): T {
  if (ttlMs <= 0) return load();
  const hit = stale.get(key);
  if (!hit) {
    const value = load();
    stale.set(key, { at: Date.now(), value });
    return copy(value);
  }
  if (Date.now() - hit.at >= maxAgeMs && !refreshing.has(key)) {
    refreshing.add(key);
    setImmediate(() => {
      try {
        stale.set(key, { at: Date.now(), value: load() });
      } catch {
        /* empty */
      } finally {
        refreshing.delete(key);
      }
    });
  }
  return copy(hit.value as T);
}
