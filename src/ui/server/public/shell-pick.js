
export function shellUsedAt(r, used = {}) {
  return Math.max(
    typeof used[r.id] === "number" ? used[r.id] : 0,
    Date.parse(r.inputAt ?? "") || 0,
    Date.parse(r.startedAt ?? "") || 0,
  );
}

export function latestShell(rows, ws, used = {}) {
  let best = null;
  for (const r of rows ?? [])
    if (
      r?.kind === "session" &&
      !r.exited &&
      (ws === null || r.workspace === ws)
    )
      if (!best || shellUsedAt(r, used) >= shellUsedAt(best, used)) best = r;
  return best;
}
