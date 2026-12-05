export function runtimeWarnings(r: {
  available: boolean;
  quarantined?: true;
}): string[] {
  return [
    ...(r.available ? [] : ["unavailable"]),
    ...(r.quarantined ? ["quarantined"] : []),
  ];
}

export function runtimeRank(r: {
  available: boolean;
  denTools?: boolean;
}): number {
  if (r.denTools === undefined) return 2;
  return r.available ? 0 : 1;
}
