type Patched = { ok: boolean; unknown?: true };

export function patchGiven<P extends Patched>(
  given: unknown,
  before: Record<string, unknown>,
  patch: (user: Record<string, unknown>, value: unknown) => P,
): { value: unknown; after: Record<string, unknown>; p: P } {
  const after = structuredClone(before);
  const p = patch(after, given);
  const asBool = given === "true" ? true : given === "false" ? false : null;
  if (p.ok || p.unknown || asBool === null) return { value: given, after, p };
  const again = structuredClone(before);
  const q = patch(again, asBool);
  return q.ok
    ? { value: asBool, after: again, p: q }
    : { value: given, after, p };
}
