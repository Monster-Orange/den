(() => {
  const Real = window.ResizeObserver;
  const watched = new Set();
  const ran = [];
  const tag = (el) =>
    `${el.tagName.toLowerCase()}#${el.id}.${el.getAttribute("class") ?? ""}`;
  const size = (el) => {
    const r = el.getBoundingClientRect();
    return `${r.width.toFixed(2)}x${r.height.toFixed(2)}`;
  };
  window.ResizeObserver = class extends Real {
    constructor(cb) {
      const made = (new Error().stack ?? "")
        .split("\n")
        .filter((l) => !l.includes("web-inspector:"))
        .slice(0, 4)
        .join(" | ");
      super((entries, o) => {
        const before = [...watched].map((el) => [el, size(el)]);
        cb(entries, o);
        const changed = before
          .filter(([el, was]) => size(el) !== was)
          .map(([el, was]) => `changed ${tag(el)} ${was}->${size(el)}`);
        ran.push(
          [
            `observer ${made}`,
            `saw ${entries.map((e) => tag(e.target)).join(",")}`,
            ...changed,
          ].join("; "),
        );
        if (ran.length > 20) ran.shift();
      });
    }
    observe(el, opts) {
      watched.add(el);
      super.observe(el, opts);
    }
  };
  window.addEventListener("error", (e) => {
    if (!e.message.includes("ResizeObserver loop")) return;
    const page = location.pathname + location.search;
    console.log([`resize-loop-report ${page}`, ...ran].join("\n  "));
  });
})();
