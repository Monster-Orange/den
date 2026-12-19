export const safeLink = (l) =>
  typeof l === "string" && (/^\/(?!\/)/.test(l) || /^https?:\/\//.test(l))
    ? l
    : "";

const many = (n) => n.links?.length > 1;
const tr = (k) => globalThis.window?.denShell?.t?.(k) ?? k;

export const multiClass = (n) =>
  many(n) || n.links?.some((l) => l.screen) ? " multi" : "";

export function agentLinks(n, esc) {
  return (n.links ?? [])
    .map(
      (l) =>
        (many(n) && safeLink(l.href)
          ? `<a class="den-bell-one" data-bell="open-one" href="${esc(l.href)}">${esc(l.label)}</a>`
          : "") +
        (l.screen
          ? `<details class="den-bell-one" data-bell="screen"><summary>${esc(tr("bell.screen"))}</summary><pre>${esc(l.screen)}</pre></details>`
          : ""),
    )
    .join("");
}

const CSS = [
  ".den-bell-row[data-coach-note] > a.den-btn { flex: 0 0 auto; align-self: flex-start; }",
  "@media (max-width: 640px) { .den-bell-row[data-coach-note] { flex-wrap: wrap; } .den-bell-row[data-coach-note] > a[data-bell=open]:not(.den-btn) { flex: 1 1 calc(100% - 100px); } .den-bell-row[data-coach-note] > a.den-btn { margin-left: 26px; min-height: 44px; } }",
  "#den-bell [data-coach-dot] { position: absolute; top: 4px; right: 4px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent-fill); }",
  "#den-bell [data-coach-dot][hidden] { display: none; }",
  ".den-bell-row.multi { flex-wrap: wrap; }",
  ".den-bell-one { flex-basis: 100%; padding-left: 16px; font-size: 12.5px; overflow-wrap: anywhere; }",
  ".den-bell-one pre { white-space: pre-wrap; max-height: 240px; overflow: auto; margin: 4px 0 0; }",
].join("\n");
const style = globalThis.document?.createElement?.("style");
if (style) {
  style.textContent = CSS;
  globalThis.document.head?.append(style);
}
