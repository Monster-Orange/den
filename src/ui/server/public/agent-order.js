
export function orderable(r, serverWs) {
  return !!r && r.kind === "agent" && !!r.agent && r.workspace !== serverWs;
}

export function pinnable(r) {
  return (
    !!r &&
    r.kind === "agent" &&
    !!r.agent &&
    !r.server &&
    r.workspace !== "den-server"
  );
}

export function listOrderable(r, serverWs, mine) {
  if (r?.workspace === serverWs || r?.server) return false;
  return orderable(r, serverWs) || (pinnable(r) && (!!r.pinned || mine));
}

export function orderGroup(rows, r, stoppedOf) {
  if (!r || r.kind !== "agent" || !r.agent) return [];
  const side = !!stoppedOf(r);
  return rows
    .filter(
      (s) =>
        s.kind === "agent" &&
        s.agent &&
        s.workspace === r.workspace &&
        !!stoppedOf(s) === side,
    )
    .map((s) => s.agent);
}

export function orderTo(ids, id, dir) {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  if (dir === "up" || dir === "top")
    return i > 0 ? { before: ids[dir === "up" ? i - 1 : 0] } : null;
  if (dir === "down") return i < ids.length - 1 ? { after: ids[i + 1] } : null;
  return null;
}

export function dropTo(ids, id, target, after) {
  const i = ids.indexOf(id);
  const j = ids.indexOf(target);
  if (i < 0 || j < 0 || i === j) return null;
  if (after ? j + 1 === i : j - 1 === i) return null;
  return after ? { after: target } : { before: target };
}
