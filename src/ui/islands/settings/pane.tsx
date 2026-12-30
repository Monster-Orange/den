import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef } from "react";
import { denQuery } from "../query/entry.js";
import {
  SettingRowView,
  reactable,
  type Queue,
  type RowData,
} from "../../../../packages/den-ui/src/react/index.js";

export type ShellRow = RowData;
export { reactable, type Queue };

export interface OverlayOptions<Data> {
  pane: string;
  key: readonly unknown[];
  load: () => Promise<Data>;
  rowsOf: (data: Data) => ShellRow[];
  lang: string;
  queue?: Queue;
}

const slotOf = (body: HTMLElement, id: string): HTMLElement | null =>
  body.querySelector<HTMLElement>(
    `[data-dn-row][data-entry="${CSS.escape(id)}"]`,
  );

const touched = (row: HTMLElement | null): boolean =>
  !!row &&
  (row.hasAttribute("data-dn-changed") ||
    [...row.querySelectorAll<HTMLInputElement>("input, textarea")].some((c) =>
      c.type === "checkbox" || c.type === "radio"
        ? c.checked !== c.defaultChecked
        : c.value !== c.defaultValue,
    ) ||
    [...row.querySelectorAll<HTMLSelectElement>("select")].some(
      (c) =>
        [...c.options].some((op) => op.defaultSelected) &&
        !c.selectedOptions[0]?.defaultSelected,
    ));

const inUse = (row: HTMLElement): boolean => {
  const at = document.activeElement;
  return (
    row.contains(at) &&
    !!at?.matches(
      "textarea, input:not([type=checkbox]):not([type=radio]):not([type=button])",
    )
  );
};

const hostOf = (body: HTMLElement, id: string): HTMLElement | null =>
  body.querySelector<HTMLElement>(`[data-react-row="${CSS.escape(id)}"]`);

const replaced = new WeakMap<HTMLElement, HTMLElement>();

const hostFor = (slot: HTMLElement): HTMLElement => {
  const host = document.createElement("div");
  host.style.display = "contents";
  host.dataset.reactRow = slot.dataset.entry ?? "";
  slot.after(host);
  replaced.set(host, slot);
  return host;
};

const queueOf = (body: HTMLElement, o: { queue?: Queue }): Queue | undefined =>
  o.queue ??
  (body.closest("dialog") as unknown as { _dnQueue?: Queue } | null)?._dnQueue;

function Overlay<Data>({
  body,
  o,
}: {
  body: HTMLElement;
  o: OverlayOptions<Data>;
}) {
  const q = useQuery({ queryKey: o.key, queryFn: o.load });
  const held = useRef(new Map<string, ShellRow>());
  const rows = useMemo(
    () =>
      (q.data ? o.rowsOf(q.data) : []).map((r) => {
        const kept = touched(slotOf(body, r.id))
          ? held.current.get(r.id)
          : undefined;
        const row = kept ?? r;
        held.current.set(r.id, row);
        return row;
      }),
    [q.data, o, body],
  );
  const queue: Queue = (row, id, value, el) =>
    queueOf(body, o)?.(row, id, value, el);
  const slots = useMemo(() => {
    const seen = new Map<string, HTMLElement>();
    for (const r of rows) {
      if (!reactable(r)) continue;
      const found = slotOf(body, r.id);
      const host =
        hostOf(body, r.id) ??
        (found && !touched(found) && !inUse(found) ? hostFor(found) : null);
      if (host) seen.set(r.id, host);
    }
    return seen;
  }, [rows, body]);
  // effect: the DOM, a classic row leaves in the same task its React row appears, with its focus
  useLayoutEffect(() => {
    body.removeAttribute("data-react-pending");
    for (const host of slots.values()) {
      const slot = replaced.get(host);
      if (!slot) continue;
      replaced.delete(host);
      const had = slot.contains(document.activeElement);
      slot.remove();
      if (!had) continue;
      host
        .querySelector<HTMLElement>("input, select, textarea, button")
        ?.focus({ preventScroll: true });
    }
  }, [slots, rows]);
  return (
    <>
      {rows.map((r) => {
        const host = slots.get(r.id);
        return host
          ? createPortal(
              <SettingRowView row={r} lang={o.lang} queue={queue} />,
              host,
              r.id,
            )
          : null;
      })}
    </>
  );
}

export function mountOverlay<Data>(
  body: HTMLElement,
  o: OverlayOptions<Data>,
): () => void {
  const host = document.createElement("div");
  host.dataset.reactPane = o.pane;
  host.hidden = true;
  body.append(host);
  const root = createRoot(host);
  root.render(
    <QueryClientProvider client={denQuery.client}>
      <Overlay body={body} o={o} />
    </QueryClientProvider>,
  );
  return () => {
    root.unmount();
    host.remove();
  };
}
