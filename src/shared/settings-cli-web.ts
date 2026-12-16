const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

export function setWebKey(
  user: Record<string, unknown>,
  key: string,
  value: boolean | null,
): void {
  const w = isObj(user.web) ? { ...user.web } : {};
  if (value === null) delete w[key];
  else w[key] = value;
  if (Object.keys(w).length) user.web = w;
  else delete user.web;
}

export function patchLocalReads(
  user: Record<string, unknown>,
  reads: unknown,
  apply: (() => void)[],
): string | null {
  if (reads === undefined) return null;
  if (!isObj(reads)) return "web_local_reads is an object: need_proof";
  const lr = reads.need_proof;
  if (lr !== null && typeof lr !== "boolean")
    return "web_local_reads.need_proof is true, false or null";
  apply.push(() => setWebKey(user, "local_reads_need_proof", lr));
  return null;
}
