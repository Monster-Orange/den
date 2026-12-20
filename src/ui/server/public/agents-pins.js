const startOf = (r) => r.startedAt ?? "";

export function splitPinned(rows) {
  const pinned = [];
  const rest = [];
  for (const r of rows)
    (r.pinned && !r.server && r.workspace !== "den-server" ? pinned : rest).push(r);
  pinned.sort((a, b) => (a.pin ?? 0) - (b.pin ?? 0));
  return { pinned, rest };
}

export function inMyOrder(rows) {
  const place = (r) => (typeof r.mine === "number" ? r.mine : Infinity);
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const pa = place(a.r);
      const pb = place(b.r);
      if (pa !== pb) return pa === Infinity ? 1 : pb === Infinity ? -1 : pa - pb;
      const sa = startOf(a.r);
      const sb = startOf(b.r);
      return sa === sb ? a.i - b.i : sa < sb ? -1 : 1;
    })
    .map((x) => x.r);
}

export function placed(ids, id, to) {
  const other = to?.before ?? to?.after;
  const rest = ids.filter((x) => x !== id);
  const i = rest.indexOf(other);
  if (i < 0 || !ids.includes(id)) return ids;
  const at = i + (to.after !== undefined ? 1 : 0);
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}
