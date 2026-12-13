import { orderTo, orderable } from "/agent-order.js";
import { inMyOrder, placed, splitPinned } from "/agents-pins.js";
import { SERVER_WS, agentPath, api, st, t } from "/agents-core.js";
import { displayName, groupOf } from "/agents-rows.js";
import { refresh } from "/agents-data.js";
import { paintList, visibleRows } from "/agents-list.js";

function orderScope(r) {
  const rows = visibleRows().filter((x) => x.kind === "agent");
  if (r.pinned)
    return { within: "pinned", ids: splitPinned(rows).pinned.map((x) => x.agent) };
  if (st.by === "mine")
    return {
      within: "mine",
      ids: inMyOrder(rows.filter((x) => !x.pinned)).map((x) => x.agent),
    };
  return null;
}

function pinItems(r) {
  if (!orderable(r, SERVER_WS)) return [];
  return [
    {
      label: t(r.pinned ? "ag.unpin" : "ag.pin"),
      onSelect: () => void pinRow(r, !r.pinned, false),
    },
  ];
}

const rowButton = (r) =>
  st.root?.querySelector(`#agl button[data-id="${CSS.escape(r.id)}"]`);

async function pinRow(r, pinned, focusRow) {
  await window.denShell.busyAction(
    "save",
    (headers) => api("POST", agentPath(r, "order"), { pinned }, { headers }),
    {
      button: rowButton(r),
      success: () =>
        t(pinned ? "ag.pinned" : "ag.unpinned", { id: displayName(r) }),
    },
  );
  await refresh();
  if (focusRow)
    st.root
      ?.querySelector(`#agl button.agr[data-id="${CSS.escape(r.id)}"]`)
      ?.focus();
}

function orderItems(r, focusRow) {
  if (!orderable(r, SERVER_WS)) return [];
  const scope = orderScope(r);
  const ids = scope ? scope.ids : groupOf(r);
  return [
    ["up", "ag.ord.up"],
    ["down", "ag.ord.down"],
    ["top", "ag.ord.top"],
  ]
    .filter(([dir]) => orderTo(ids, r.agent, dir))
    .map(([dir, key]) => ({
      label: t(key),
      onSelect: () => void moveDir(r, dir, focusRow),
    }));
}

const moveDir = (r, dir, focusRow) => {
  const scope = orderScope(r);
  return scope
    ? moveScoped(r, scope, orderTo(scope.ids, r.agent, dir), focusRow)
    : moveOrder(r, orderTo(groupOf(r), r.agent, dir), focusRow);
};

const moveScoped = (r, scope, to, focusRow) =>
  to
    ? saveShown(r, scope.within, placed(scope.ids, r.agent, to), {}, focusRow)
    : undefined;

async function saveShown(r, within, shown, { pinned }, focusRow) {
  await window.denShell.busyAction(
    "save",
    async (headers) => {
      const post = (body) =>
        api("POST", agentPath(r, "order"), body, { headers });
      if (pinned !== undefined)
        await api("POST", agentPath(r, "order"), { pinned });
      await post({ within, shown });
    },
    { button: rowButton(r) },
  );
  await refresh();
  announceOrder(
    t("ag.ord.moved", {
      name: displayName(r),
      n: shown.indexOf(r.agent) + 1,
      of: shown.length,
    }),
  );
  if (focusRow)
    st.root
      ?.querySelector(`#agl button.agr[data-id="${CSS.escape(r.id)}"]`)
      ?.focus();
}

function neighbourTo(ids, r) {
  const peers = new Set(groupOf(r));
  const i = ids.indexOf(r.agent);
  const before = ids.slice(0, i).reverse().find((x) => peers.has(x));
  if (before) return { after: before };
  const after = ids.slice(i + 1).find((x) => peers.has(x));
  return after ? { before: after } : null;
}

async function dropRow(r, { from, to, shown, near }) {
  if (to === "pinned")
    return saveShown(
      r,
      "pinned",
      shown,
      { pinned: r.pinned ? undefined : true },
      true,
    );
  if (to === "mine")
    return saveShown(
      r,
      "mine",
      shown,
      { pinned: from === "pinned" ? false : undefined },
      true,
    );
  if (from === "pinned") await pinRow(r, false, false);
  return moveOrder(r, neighbourTo(near, r), true);
}

async function moveOrder(r, to, focusRow) {
  if (!to) return;
  showMoved(r, to);
  const row = st.root?.querySelector(
    `#agl button.agr[data-id="${CSS.escape(r.id)}"]`,
  );
  const release = window.denShell.holdRow?.(row) ?? (async () => {});
  const errEl = st.root?.querySelector("#ag-order-err");
  let out = false;
  try {
    await api("POST", agentPath(r, "order"), { to });
    out = true;
    if (errEl) errEl.hidden = true;
  } catch (e) {
    if (errEl) {
      errEl.textContent =
        `${t("busy.ordF", { id: displayName(r) })} ${e?.message || ""}`.trim();
      errEl.hidden = false;
    }
  } finally {
    await release();
  }
  await refresh();
  if (!out) return;
  const now =
    (st.data?.sessions ?? []).find(
      (s) =>
        s.kind === "agent" &&
        s.agent === r.agent &&
        s.workspace === r.workspace,
    ) ?? r;
  const ids = groupOf(now);
  announceOrder(
    t("ag.ord.moved", {
      name: displayName(now),
      n: ids.indexOf(r.agent) + 1,
      of: ids.length,
    }),
  );
  if (focusRow)
    st.root
      ?.querySelector(`#agl button.agr[data-id="${CSS.escape(now.id)}"]`)
      ?.focus();
}

function showMoved(r, to) {
  const all = st.data?.sessions;
  if (!all) return;
  const from = all.indexOf(r);
  const other = all.find(
    (s) =>
      s.kind === "agent" &&
      s.workspace === r.workspace &&
      s.agent === (to.before ?? to.after),
  );
  if (from < 0 || !other) return;
  const rest = all.filter((s) => s !== r);
  const at = rest.indexOf(other) + (to.after ? 1 : 0);
  st.data.sessions = [...rest.slice(0, at), r, ...rest.slice(at)];
  let n = 0;
  for (const s of st.data.sessions)
    if (s.kind === "agent" && s.agent && s.workspace === r.workspace)
      s.place = n++;
  paintList();
}

function announceOrder(text) {
  const el = st.root?.querySelector("#ag-order-live");
  if (!el) return;
  el.textContent = "";
  requestAnimationFrame(() => (el.textContent = text));
}

export { dropRow, moveDir, moveOrder, orderItems, pinItems, pinRow };
