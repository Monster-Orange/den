import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { denQuery } from "../query/entry.js";
import {
  Field,
  NumberField,
  SectionHeader,
  Select,
  SettingsPanel,
  Toggle,
  type Draft,
  type SettingsPanelWords,
  type Values,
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

export interface PaneOptions<Data> {
  key: readonly unknown[];
  load: () => Promise<Data>;
  rowsOf: (data: Data) => ShellRow[];
  save: (changes: { id: string; value: unknown }[]) => Promise<Data>;
  words: SettingsPanelWords;
  legacyHtml?: (row: ShellRow) => string;
  onDirtyChange?: (dirty: boolean) => void;
  onLegacyRows?: () => void;
}

const KINDS = new Set(["toggle", "text", "picker"]);

const viaReact = (r: ShellRow, o: { legacyHtml?: unknown }): boolean =>
  KINDS.has(r.kind) && (reactable(r) || !o.legacyHtml);

export const reactable = (r: ShellRow): boolean =>
  KINDS.has(r.kind) &&
  !r.readOnly &&
  !(r as { form?: unknown }).form &&
  !String(r.id).includes("|");

const valueOf = (r: ShellRow): unknown =>
  r.kind === "toggle"
    ? Boolean(r.checked)
    : r.type === "number"
      ? Number(r.value)
      : (r.value ?? "");

function Legacy({ html, onMount }: { html: string; onMount?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const mounted = useRef(onMount);
  mounted.current = onMount;
  useEffect(() => {
    if (!ref.current) return;
    ref.current.innerHTML = html;
    mounted.current?.();
  }, [html]);
  return <div ref={ref} data-legacy-row="" />;
}

function RowView<Data>({
  row,
  draft,
  o,
}: {
  row: ShellRow;
  draft: Draft;
  o: PaneOptions<Data>;
}) {
  if (!viaReact(row, o))
    return o.legacyHtml ? (
      <Legacy html={o.legacyHtml(row)} onMount={o.onLegacyRows} />
    ) : null;
  const id = row.id;
  const common = { id, label: row.label ?? "", help: row.help };
  const v = draft.values[id];
  if (row.kind === "toggle")
    return (
      <Toggle
        {...common}
        checked={Boolean(v)}
        disabled={row.readOnly}
        onChange={(c) => draft.set(id, c)}
      />
    );
  if (row.kind === "picker")
    return (
      <Select
        {...common}
        value={String(v ?? "")}
        options={row.options ?? []}
        disabled={row.readOnly}
        onChange={(x) => draft.set(id, x)}
      />
    );
  if (row.type === "number")
    return (
      <NumberField
        {...common}
        value={Number(v)}
        min={row.min}
        max={row.max}
        step={row.step}
        disabled={row.readOnly}
        onChange={(n) => draft.set(id, n)}
      />
    );
  return (
    <Field {...common}>
      {({ id: inId, describedBy }) => (
        <input
          type="text"
          id={inId}
          value={String(v ?? "")}
          readOnly={row.readOnly}
          aria-describedby={describedBy}
          onChange={(e) => draft.set(id, e.target.value)}
        />
      )}
    </Field>
  );
}

function Pane<Data>({ o }: { o: PaneOptions<Data> }) {
  const q = useQuery({ queryKey: o.key, queryFn: o.load });
  const rows = useMemo(() => (q.data ? o.rowsOf(q.data) : []), [q.data, o]);
  const initial = useMemo<Values>(
    () =>
      Object.fromEntries(
        rows.filter((r) => viaReact(r, o)).map((r) => [r.id, valueOf(r)]),
      ),
    [rows, o],
  );
  const save = denQuery.save<Data, { id: string; value: unknown }[]>(
    o.key,
    o.save,
  );
  if (!q.data) return null;
  return (
    <SettingsPanel
      initial={initial}
      words={o.words}
      onDirtyChange={o.onDirtyChange}
      save={async (changes) => {
        await save(changes);
      }}
    >
      {(draft) =>
        rows.map((r) =>
          r.kind === "section" ? (
            <SectionHeader key={r.id}>{r.title ?? r.label}</SectionHeader>
          ) : (
            <RowView key={r.id} row={r} draft={draft} o={o} />
          ),
        )
      }
    </SettingsPanel>
  );
}

export function mountPane<Data>(
  el: HTMLElement,
  o: PaneOptions<Data>,
): () => void {
  const root = createRoot(el);
  root.render(
    <QueryClientProvider client={denQuery.client}>
      <Pane o={o} />
    </QueryClientProvider>,
  );
  return () => root.unmount();
}

export interface OverlayOptions<Data> {
  pane: string;
  key: readonly unknown[];
  load: () => Promise<Data>;
  rowsOf: (data: Data) => ShellRow[];
  save: (changes: { id: string; value: unknown }[]) => Promise<Data>;
  words: SettingsPanelWords;
  onDirtyChange?: (dirty: boolean) => void;
}

const taken = new WeakSet<HTMLElement>();

const slotOf = (body: HTMLElement, id: string): HTMLElement | null =>
  body.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);

function Overlay<Data>({
  body,
  o,
}: {
  body: HTMLElement;
  o: OverlayOptions<Data>;
}) {
  const q = useQuery({ queryKey: o.key, queryFn: o.load });
  const rows = useMemo(() => (q.data ? o.rowsOf(q.data) : []), [q.data, o]);
  const mine = useMemo(
    () =>
      rows.filter(
        (r) => reactable(r) && !r.readOnly && slotOf(body, r.id) !== null,
      ),
    [rows, body],
  );
  const initial = useMemo<Values>(
    () => Object.fromEntries(mine.map((r) => [r.id, valueOf(r)])),
    [mine],
  );
  const save = denQuery.save<Data, { id: string; value: unknown }[]>(
    o.key,
    o.save,
  );
  if (!q.data || !mine.length) return null;
  return (
    <SettingsPanel
      initial={initial}
      words={o.words}
      onDirtyChange={o.onDirtyChange}
      save={async (changes) => {
        await save(changes);
      }}
    >
      {(draft) =>
        mine.map((r) => {
          const slot = slotOf(body, r.id);
          if (!slot) return null;
          if (!taken.has(slot)) {
            taken.add(slot);
            slot.replaceChildren();
          }
          return createPortal(
            <RowView
              row={r}
              draft={draft}
              o={{ ...o, legacyHtml: undefined }}
            />,
            slot,
            r.id,
          );
        })
      }
    </SettingsPanel>
  );
}

export function mountOverlay<Data>(
  body: HTMLElement,
  o: OverlayOptions<Data>,
): () => void {
  const host = document.createElement("div");
  host.dataset.reactPane = o.pane;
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
