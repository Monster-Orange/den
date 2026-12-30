type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export function mergeChanges<T>(was: T, mine: T, now: T): T {
  return merged(was, mine, now) as T;
}

function merged(was: unknown, mine: unknown, now: unknown): unknown {
  if (same(was, mine)) return now;
  const before = was ?? {};
  const after = mine ?? {};
  const current = now ?? {};
  if (!isObj(before) || !isObj(after) || !isObj(current)) return mine;
  const out: Obj = {};
  for (const k of new Set([...Object.keys(current), ...Object.keys(after)])) {
    const v = merged(before[k], after[k], current[k]);
    if (v !== undefined) out[k] = v;
  }
  return mine === undefined && !Object.keys(out).length ? undefined : out;
}
