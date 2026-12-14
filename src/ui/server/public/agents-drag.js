import { sortable } from "/kit/sortable.js";
import { st, t } from "/agents-core.js";
import { paintList, visibleRows } from "/agents-list.js";
import { dropRow } from "/agents-order-actions.js";
import { groupOf, inStopped } from "/agents-rows.js";

const rowFor = (item) =>
  visibleRows().find(
    (r) =>
      r.kind === "agent" &&
      r.agent === item.dataset.sortRow &&
      r.workspace === item.dataset.sortWs,
  );

const itemsIn = (list) => [...list.querySelectorAll("[data-sort-row]")];

function takesBack(r, list) {
  const name = list.dataset.sortList;
  if (name === "mine") return true;
  if (name === "stopped") return inStopped(r);
  if (name === `project:${r.workspace}`) return !inStopped(r);
  if (!name.startsWith("band:") || inStopped(r)) return false;
  const peers = new Set(groupOf(r));
  return itemsIn(list).some(
    (x) =>
      x.dataset.sortWs === r.workspace &&
      x.dataset.sortRow !== r.agent &&
      peers.has(x.dataset.sortRow),
  );
}

export function wireDrag(agl) {
  const release = () => {
    const was = st.drag;
    st.drag = null;
    return was;
  };
  sortable(agl, {
    item: "[data-sort-row]",
    handle: "[data-grip]",
    list: "[data-sort-list]",
    strip: [
      "data-id",
      "data-agent",
      "data-grip",
      "data-sort-row",
      "data-sort-ws",
    ],
    gapLabel: (item, list) => {
      const rows = itemsIn(list);
      return t("ag.ord.lands", { n: rows.indexOf(item) + 1, of: rows.length });
    },
    canDrag: (item) =>
      !item.closest(".agord") && Boolean(item.querySelector("[data-grip]")),
    allow: (item, list) => {
      const name = list.dataset.sortList;
      if (name === "pinned" || name === st.drag.from) return true;
      return st.drag.from === "pinned" && takesBack(st.drag.r, list);
    },
    onStart: (item) => {
      st.drag = {
        r: rowFor(item),
        from: item.closest("[data-sort-list]").dataset.sortList,
      };
    },
    onDrop: ({ list }) => {
      const { r, from } = release();
      agl.denHtml = null;
      if (!r) return paintList();
      const items = itemsIn(list);
      void dropRow(r, {
        from,
        to: list.dataset.sortList,
        shown: items.map((x) => x.dataset.sortRow),
        near: items
          .filter((x) => x.dataset.sortWs === r.workspace)
          .map((x) => x.dataset.sortRow),
      });
    },
    onEnd: () => {
      if (release()) paintList();
    },
  });
}
