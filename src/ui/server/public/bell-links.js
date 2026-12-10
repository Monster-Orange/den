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
