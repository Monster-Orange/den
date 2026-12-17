
export const LAYERS =
  'dialog[open], [role="dialog"], [role="alertdialog"], .den-drawer';

export const SKIP = [
  ".fb-dlg",
  ".bz-dlg",
  ".den-rail",
  ".den-rail-box",
  ".den-bell-ask",
  "[data-dk-noreport]",
].join(", ");

export const FOOTERS = [
  ".cl-footer",
  ".den-svp-foot",
  ".btns",
  ".dk-ft",
  "[data-dk-foot]",
];

function popoverOpen(el) {
  try {
    return el.matches(":popover-open");
  } catch {
    return false;
  }
}

function shown(el) {
  if (el.hidden || el.closest("[hidden]")) return false;
  if (el.tagName === "DIALOG" && !el.open && !popoverOpen(el)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function own(layer, el) {
  return el.closest(LAYERS) === layer;
}

export function addTo(layer, html) {
  if (!html || layer.matches(SKIP) || layer.closest(SKIP)) return false;
  if (!shown(layer)) return false;
  const has = [...layer.querySelectorAll("[data-den-report], [data-dk-report-open]")].some((b) =>
    own(layer, b),
  );
  if (has) return false;
  for (const sel of FOOTERS) {
    const foot = [...layer.querySelectorAll(sel)].find((f) => own(layer, f));
    if (foot) {
      foot.insertAdjacentHTML("afterbegin", html);
      foot.firstElementChild?.classList.add("den-rb-in");
      return true;
    }
  }
  const foot = document.createElement("div");
  foot.className = "den-rb-foot";
  foot.innerHTML = html;
  layer.append(foot);
  return true;
}

export function sweep(html, root = document) {
  let n = 0;
  for (const layer of root.querySelectorAll(LAYERS))
    if (addTo(layer, html)) n++;
  return n;
}

let started = false;

export function startReportInjector({ button, off }) {
  if (started) return;
  started = true;
  const watched = new WeakSet();
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  };
  const inner = new MutationObserver(queue);
  function run() {
    queued = false;
    if (off()) return;
    sweep(button());
    for (const layer of document.querySelectorAll(LAYERS)) {
      if (watched.has(layer) || layer.matches(SKIP)) continue;
      watched.add(layer);
      inner.observe(layer, { childList: true, subtree: true });
    }
  }
  const isLayer = (n) =>
    n.nodeType === 1 && (n.matches(LAYERS) || !!n.querySelector(LAYERS));
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "attributes" ? r.target.matches(LAYERS) : false)
        return queue();
      if (r.target.tagName === "DIALOG") return queue();
      for (const n of r.addedNodes) if (isLayer(n)) return queue();
    }
  }).observe(document.documentElement, {
    attributes: true,
    subtree: true,
    attributeFilter: ["open", "hidden", "popover"],
  });
  new MutationObserver((records) => {
    for (const r of records)
      for (const n of r.addedNodes) if (isLayer(n)) return queue();
  }).observe(document.body, { childList: true });
  document.addEventListener("toggle", queue, true);
  queue();
}
