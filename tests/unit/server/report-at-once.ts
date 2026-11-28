import type { BrowserContext, Page } from "playwright";

export const OWN_REPORT = [
  "#den-bell-pop",
  ".den-svp",
  "dialog#dg-pop",
  "#den-lock-pop",
  ".den-agd",
];

const WATCH = (sels: string[]) => `(() => {
  const sels = ${JSON.stringify(sels)};
  window.__reportMisses = [];
  window.__reportSeen = [];
  const shown = (el) => {
    if (el.hidden || el.closest("[hidden]")) return false;
    if (getComputedStyle(el).visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const look = () => {
    for (const sel of sels)
      for (const el of document.querySelectorAll(sel)) {
        if (!shown(el)) continue;
        if (!window.__reportSeen.includes(sel)) window.__reportSeen.push(sel);
        if (!el.querySelector("[data-den-report]") &&
            !window.__reportMisses.includes(sel))
          window.__reportMisses.push(sel);
      }
  };
  new MutationObserver(look).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["hidden", "open", "class", "style", "popover"],
  });
})();`;

export async function reportAtOnce(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript({ content: WATCH(OWN_REPORT) });
}

export function reportMisses(p: Page): Promise<string[]> {
  return p.evaluate("window.__reportMisses") as Promise<string[]>;
}

export function reportSeen(p: Page): Promise<string[]> {
  return p.evaluate("window.__reportSeen") as Promise<string[]>;
}
