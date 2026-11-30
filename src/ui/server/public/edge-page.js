import { dockerState, tlsStrategy } from "/page-kit/ui/value-words.js";
import { cardShown } from "./address-card.js";

const t = (key, vars) => globalThis.window?.denShell?.t?.(key, vars) ?? key;

function esc(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

function link(url, text) {
  return /^https?:\/\//.test(String(url))
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text ?? url)}</a>`
    : esc(text ?? url);
}

export function tlsNote(tls) {
  if (!tls) return "";
  if (tls.from === "implicit" || tls.implicit) return t("edge.tls.implicit");
  if (tls.from === "legacy") return t("edge.tls.legacy");
  return t("edge.tls.set");
}

function tile(k, v, s, bad) {
  return (
    `<div class="tile${bad ? " bad" : ""}"><div class="k">${esc(k)}</div>` +
    `<div class="v">${esc(v)}</div><div class="s">${s}</div></div>`
  );
}

function table(cols, rows, empty) {
  if (!rows.length) return `<p class="none">${esc(empty)}</p>`;
  return (
    `<div class="tablewrap"><table class="svc"><thead><tr>` +
    cols.map((c) => `<th scope="col">${esc(c)}</th>`).join("") +
    `</tr></thead><tbody>` +
    rows
      .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
      .join("") +
    `</tbody></table></div>`
  );
}

export function certHeading(strategy, issued) {
  if (strategy === "files") return t("edge.cert.files");
  return t(issued ? "edge.cert.names" : "edge.cert.planned");
}

export function edgeView(st) {
  if (!st || st.configured === false)
    return (
      `<div class="empty"><b>${esc(t("edge.none"))}</b>` +
      (st?.unreachable
        ? ` ${esc(t("edge.unreachable"))}`
        : st?.error
          ? ` <code translate="no">${esc(st.error)}</code>`
          : "") +
      `</div>`
    );
  const tls = st.tls ?? { strategy: "none" };
  const none = tls.strategy === "none";
  const ports = st.ports
    ? none
      ? t("edge.ports.httpOnly", { http: st.ports.http })
      : `:${st.ports.http} / :${st.ports.https}`
    : t("edge.ports.none");
  const fronted = !st.ports;
  const trust = none
    ? "—"
    : fronted
      ? t("edge.trust.fronted")
      : st.caTrusted === null || st.caTrusted === undefined
        ? t("edge.trust.unknown")
        : st.caTrusted
          ? t("edge.trust.yes")
          : t("edge.trust.no");
  const included = Array.isArray(st.included) ? st.included : [];
  const stacks = Array.isArray(st.stacks) ? st.stacks : [];
  const errors = [
    ...(Array.isArray(st.includedErrors) ? st.includedErrors : []),
    ...(Array.isArray(st.stackErrors) ? st.stackErrors : []),
  ];
  const certNames = Array.isArray(st.certNames) ? st.certNames : [];
  const tiles = [
    tile(
      t("edge.k.container"),
      st.up ? t("edge.up") : t("edge.down"),
      `<span class="mono">${esc(st.container)}</span>: ${esc(dockerState(st.state))}`,
      !st.up,
    ),
    tile(
      t("edge.k.ports"),
      ports,
      `${esc(t("edge.network"))} <span class="mono">${esc(st.network)}</span>`,
      false,
    ),
    tile("TLS", tlsStrategy(tls.strategy), esc(tlsNote(tls)), false),
    tile(
      t("edge.k.trust"),
      trust,
      none
        ? esc(t("edge.trust.httpOnly"))
        : fronted
          ? esc(t("edge.trust.proxy"))
          : tls.ca
            ? `<span class="mono">${esc(tls.ca)}</span>`
            : esc(t("edge.trust.noCa")),
      st.caTrusted === false && !fronted,
    ),
    tile(
      t("edge.k.cert"),
      none
        ? "—"
        : st.certIssued
          ? t("edge.cert.issued")
          : t("edge.cert.notIssued"),
      none
        ? esc(t("edge.cert.httpOnly"))
        : tls.strategy === "files"
          ? esc(t("edge.cert.fromFiles"))
          : esc(t("edge.cert.n", { n: certNames.length })),
      false,
    ),
  ];
  const scheme = none ? "http://" : "https://";
  const routes = (st.routes ?? []).map((r) => [
    `<span class="mono">${esc(r.name)}</span>`,
    link(r.url),
    `<span class="mono">${esc(r.upstream)}</span>`,
    `<span class="src" translate="no">den</span>`,
  ]);
  const routerRow = (r, src) => {
    const scheme = (r.secure ?? r.tls) ? "https://" : "http://";
    return [
      `<span class="mono">${esc(r.name)}</span>`,
      r.hosts?.length
        ? r.hosts.map((h) => link(scheme + h)).join("<br>")
        : `<span class="mono rule">${esc(r.rule)}</span>`,
      `<span class="mono">${esc(r.upstream || r.service)}</span>`,
      src,
    ];
  };
  const inc = included.map((r) =>
    routerRow(
      r,
      `<span class="src" title="${esc(t("edge.src.included"))}">${esc(r.file)}</span>`,
    ),
  );
  const stk = stacks.map((r) =>
    routerRow(
      r,
      `<span class="src" title="${esc(t("edge.src.stack"))}" translate="no">stack</span> ` +
        `<span class="mono sub">${esc(r.file)}</span>`,
    ),
  );
  return (
    `<div class="sum">${tiles.join("")}</div>` +
    `<section aria-labelledby="edge-h-routes"><h2 class="sec" id="edge-h-routes">${esc(t("edge.routes"))}</h2>` +
    table(
      [t("edge.col.name"), "URL", t("edge.col.upstream"), t("edge.col.source")],
      [...routes, ...inc, ...stk],
      t("edge.routes.none"),
    ) +
    (errors.length
      ? `<ul class="errs">` +
        errors
          .map(
            (e) =>
              `<li><span class="mono">${esc(e.file)}</span>: ${esc(t("edge.notRead", { error: e.error }))}</li>`,
          )
          .join("") +
        `</ul>`
      : "") +
    `<p class="note">${esc(t("edge.routes.note"))}</p>` +
    `</section>` +
    `<section aria-labelledby="edge-h-domains"><h2 class="sec" id="edge-h-domains">${esc(t("edge.domains"))}</h2>` +
    `<ul class="names">` +
    (st.domains ?? [])
      .map(
        (d) =>
          `<li>${link(scheme + d, d)} <span class="mono sub">+ *.${esc(d)}</span></li>`,
      )
      .join("") +
    `</ul></section>` +
    (none
      ? ""
      : `<section aria-labelledby="edge-h-cert"><h2 class="sec" id="edge-h-cert">${esc(certHeading(tls.strategy, st.certIssued))}</h2>` +
        (certNames.length
          ? `<ul class="names">${certNames.map((n) => `<li class="mono">${esc(n)}</li>`).join("")}</ul>`
          : `<p class="none">${esc(t("edge.cert.none"))}</p>`) +
        `</section>`)
  );
}

export function edgeSub(st, addr = null) {
  if (!st || st.configured === false) return t("edge.notConfigured");
  const state = !cardShown(addr)
    ? dockerState(st.state)
    : addr.wantedAnswer === "other"
      ? t("edgeAddr.sub.held", { port: addr.port })
      : t("edgeAddr.sub.none");
  return `${st.org} / ${st.container} · ${state}`;
}

export async function mountEdge(root, sub, fetchFn = fetch, address = null) {
  let st;
  try {
    const r = await fetchFn("/api/edge");
    st = await r.json();
  } catch {
    st = { configured: false, unreachable: true };
  }
  if (sub)
    sub.textContent = st.unreachable ? t("edge.unreachable") : edgeSub(st);
  root.innerHTML = edgeView(st);
  root.removeAttribute("aria-busy");
  if (address && sub && !st.unreachable) {
    const addr = await Promise.resolve(address).catch(() => null);
    sub.textContent = edgeSub(st, addr);
  }
  return st;
}
