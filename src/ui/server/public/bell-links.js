export const safeLink = (l) =>
  typeof l === "string" && (/^\/(?!\/)/.test(l) || /^https?:\/\//.test(l))
    ? l
    : "";

const many = (n) => n.links?.length > 1;
const named = (n) =>
  many(n) ||
  ["bell.m.accountStill", "bell.m.accountWaiting"].includes(n.msg?.key) ||
  Boolean(n.pair);
const tr = (k) => globalThis.window?.denShell?.t?.(k) ?? k;

export const multiClass = (n) =>
  named(n) || n.links?.some((l) => l.screen) ? " multi" : "";

export function agentLinks(n, esc) {
  return (n.links ?? [])
    .map(
      (l) =>
        (named(n) && safeLink(l.href)
          ? `<a class="den-bell-one" data-bell="open-one" href="${esc(l.href)}">${esc(l.label)}</a>`
          : "") +
        (l.screen
          ? `<details class="den-bell-one" data-bell="screen"><summary>${esc(tr("bell.screen"))}</summary><pre>${esc(l.screen)}</pre></details>`
          : ""),
    )
    .join("");
}

const ROW_STYLES = [
  ".den-bell-row[data-coach-note] > a.den-btn { flex: 0 0 auto; align-self: flex-start; }",
  "@media (max-width: 640px) { .den-bell-row[data-coach-note] { flex-wrap: wrap; } .den-bell-row[data-coach-note] > a[data-bell=open]:not(.den-btn) { flex: 1 1 calc(100% - 100px); } .den-bell-row[data-coach-note] > a.den-btn { margin-left: 26px; min-height: 44px; } }",
  "[data-coach-note] [data-coach-icon] { flex: 0 0 16px; align-self: flex-start; margin-top: 2px; color: var(--accent-text); } [data-coach-note].read [data-coach-icon] { color: var(--muted); } [data-coach-icon] svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }",
  "[data-coach-note] a[data-bell=open] > time { display: block; margin: 2px 0 0; font-size: 12px; color: var(--muted); }",
  "#den-bell [data-coach-dot] { position: absolute; top: 4px; right: 4px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent-fill); }",
  ".den-bell-row.multi { flex-wrap: wrap; }",
  ".den-bell-row.multi > [data-bell=open] { flex: 1 1 60%; min-width: 0; }",
  ".den-bell-acts { order: 1; flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-left: 16px; }",
  ".den-bell-row .den-bell-acts a { flex: none; font-size: 12.5px; color: var(--accent-text); }",
  ".den-bell-row.multi > .den-bell-one { order: 2; }",
  ".den-bell-row.multi > a.den-bell-one { flex: 1 0 100%; }",
  ".den-bell-row .den-bell-acts ~ a.den-bell-one { flex: none; }",
  ".den-bell-row a.den-bell-one { color: var(--accent-text); }",
  ".den-bell-row .den-bell-acts ~ a.den-bell-one ~ a.den-bell-one { padding-left: 0; }",
  '.den-bell-row .den-bell-acts ~ a.den-bell-one ~ a.den-bell-one::before { content: "·"; margin-right: 8px; color: var(--muted); }',
  ".den-bell-one { flex-basis: 100%; padding-left: 16px; font-size: 12.5px; overflow-wrap: anywhere; }",
  ".den-bell-one pre { white-space: pre-wrap; max-height: 240px; overflow: auto; margin: 4px 0 0; }",
].join("\n");
const style = globalThis.document?.createElement?.("style");
if (style) {
  style.textContent = ROW_STYLES;
  globalThis.document.head?.append(style);
}

export function focusKey(at) {
  if (!at?.dataset?.bell) return "";
  const rowId = at.closest?.(".den-bell-row")?.dataset.id;
  return (
    (rowId ? `.den-bell-row[data-id="${CSS.escape(rowId)}"] ` : "") +
    `[data-bell="${at.dataset.bell}"]` +
    (at.dataset.key ? `[data-key="${CSS.escape(at.dataset.key)}"]` : "") +
    (at.dataset.sw ? `[data-sw="${at.dataset.sw}"]` : "") +
    (at.dataset.ap ? `[data-ap="${CSS.escape(at.dataset.ap)}"]` : "") +
    (at.dataset.scope ? `[data-scope="${CSS.escape(at.dataset.scope)}"]` : "")
  );
}

export const decidedKey = (decision, state) =>
  decision !== "allow"
    ? "bell.ap.denied"
    : `bell.ap.${state === "running" ? "started" : "done"}`;

export const dotTone = (n) => {
  if (n.read) return "off";
  if (n.msg?.key === "bell.m.heldRanFailed") return "bad";
  return n.kind === "waiting" || n.msg?.key === "bell.m.vschedFail"
    ? "warn"
    : "ok";
};
