export interface SingleFlight<T> {
  get(key: string, build: () => Promise<T>, fresh?: boolean): Promise<T>;
  clear(): void;
}

export function singleFlight<T>(
  ttlMs: number,
  now: () => number = Date.now,
): SingleFlight<T> {
  const entries = new Map<
    string,
    { promise: Promise<T>; settledAt: number | null }
  >();
  return {
    get(key, build, fresh = false) {
      const hit = entries.get(key);
      if (
        !fresh &&
        hit &&
        (hit.settledAt === null || now() - hit.settledAt < ttlMs)
      )
        return hit.promise;
      const entry: { promise: Promise<T>; settledAt: number | null } = {
        promise: Promise.resolve().then(build),
        settledAt: null,
      };
      entries.set(key, entry);
      entry.promise.then(
        () => {
          entry.settledAt = now();
        },
        () => {
          if (entries.get(key) === entry) entries.delete(key);
        },
      );
      return entry.promise;
    },
    clear() {
      entries.clear();
    },
  };
}
