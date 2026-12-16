import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { denQuery } from "../query/entry.js";
import {
  Field,
  NumberField,
  Select,
  Toggle,
} from "../../../../packages/den-ui/src/react/index.js";

export interface ShellRow {
  kind: string;
  id: string;
  label?: string;
  help?: string;
  checked?: boolean;
  value?: string;
  type?: string;
  min?: number;
  max?: number;
  step?: number;
  readOnly?: boolean;
  options?: { value: string; label: string }[];
  style?: string;
  title?: string;
}

export type Queue = (
  row: HTMLElement,
  id: string,
  value: unknown,
  el: HTMLElement,
) => void;

export interface OverlayOptions<Data> {
  pane: string;
  key: readonly unknown[];
  load: () => Promise<Data>;
  rowsOf: (data: Data) => ShellRow[];
  queue?: Queue;
}

const KINDS = new Set(["toggle", "text", "picker"]);

export const reactable = (r: ShellRow): boolean =>
  KINDS.has(r.kind) &&
  !r.readOnly &&
  !(r as { form?: unknown }).form &&
  !String(r.id).includes("|");

const taken = new WeakSet<HTMLElement>();

const slotOf = (body: HTMLElement, id: string): HTMLElement | null =>
  body.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);

const queueOf = (slot: HTMLElement, o: { queue?: Queue }): Queue | undefined =>
  o.queue ??
  (slot.closest("dialog") as unknown as { _dnQueue?: Queue } | null)?._dnQueue;

function RowView({
  row,
  slot,
  o,
}: {
  row: ShellRow;
  slot: HTMLElement;
  o: { queue?: Queue };
}) {
  const id = row.id;
  const common = { id, label: row.label ?? "", help: row.help };
  const put = (value: unknown, el: HTMLElement) =>
    queueOf(slot, o)?.(slot, id, value, el);
  if (row.kind === "toggle")
    return <Toggle {...common} checked={Boolean(row.checked)} onChange={put} />;
  if (row.kind === "picker")
    return (
      <Select
        {...common}
        value={String(row.value ?? "")}
        options={row.options ?? []}
        onChange={put}
      />
    );
  if (row.type === "number")
    return (
      <NumberField
        {...common}
        value={Number(row.value)}
        min={row.min}
        max={row.max}
        step={row.step}
        onChange={put}
      />
    );
  return (
    <Field {...common}>
      {({ id: inId, describedBy }) => (
        <input
          type="text"
          id={inId}
          key={String(row.value ?? "")}
          defaultValue={String(row.value ?? "")}
          aria-describedby={describedBy}
          onChange={(e) => put(e.target.value, e.target)}
        />
      )}
    </Field>
  );
}

function Overlay<Data>({
  body,
  o,
}: {
  body: HTMLElement;
  o: OverlayOptions<Data>;
}) {
  const q = useQuery({ queryKey: o.key, queryFn: o.load });
  const rows = useMemo(() => (q.data ? o.rowsOf(q.data) : []), [q.data, o]);
  return (
    <>
      {rows.map((r) => {
        if (!reactable(r)) return null;
        const slot = slotOf(body, r.id);
        if (!slot) return null;
        if (!taken.has(slot)) {
          taken.add(slot);
          slot.replaceChildren();
        }
        return createPortal(<RowView row={r} slot={slot} o={o} />, slot, r.id);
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
