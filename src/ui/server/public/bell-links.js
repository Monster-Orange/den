export const safeLink = (l) =>
  typeof l === "string" && (/^\/(?!\/)/.test(l) || /^https?:\/\//.test(l))
    ? l
    : "";

const many = (n) => n.links?.length > 1;

export const multiClass = (n) => (many(n) ? " multi" : "");

export function agentLinks(n, esc) {
  if (!many(n)) return "";
  return n.links
    .filter((l) => safeLink(l.href))
    .map(
      (l) =>
        `<a class="den-bell-one" data-bell="open-one" href="${esc(l.href)}">${esc(l.label)}</a>`,
    )
    .join("");
}
