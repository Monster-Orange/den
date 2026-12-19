import type { BrowserContext, Page } from "playwright";

const WATCH = `(() => {
  const wire = (window.__wire = { socks: [], opens: 0, closes: 0, sends: 0, clicks: [] });
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    constructor(url, protocols) {
      super(url, protocols);
      if (!String(url).includes("/io")) return;
      wire.socks.push(this);
      this.addEventListener("open", () => wire.opens++);
      this.addEventListener("close", () => wire.closes++);
    }
    send(data) {
      if (typeof data !== "string" && this.readyState === Real.OPEN) wire.sends++;
      super.send(data);
    }
  };
  document.addEventListener(
    "click",
    (e) => {
      const key = e.target.closest?.("[data-key]");
      if (key) wire.clicks.push(key.getAttribute("data-key") ?? "");
    },
    true,
  );
})()`;

const LAST = "window.__wire.socks[window.__wire.socks.length - 1]";

export const watchPaneWire = (ctx: BrowserContext) =>
  ctx.addInitScript({ content: WATCH });

export const markPaneWire = (p: Page) =>
  p.evaluate("window.__wire.sends = 0; window.__wire.clicks = [];");

export const paneWire = (p: Page) =>
  p.evaluate<string>(`(() => {
    const wire = window.__wire;
    const last = ${LAST};
    const state = last ? ["connecting", "open", "closing", "closed"][last.readyState] : "none";
    return \`sock=\${state} opens=\${wire.opens} closes=\${wire.closes} sends=\${wire.sends} clicks=\${wire.clicks.join(",")}\`;
  })()`);

export const paneSends = (p: Page) => p.evaluate<number>("window.__wire.sends");

export const closePaneSocket = (p: Page) =>
  p.evaluate(`${LAST}?.close(4000, "test")`);

export const paneSocketOpen = (p: Page) =>
  p.waitForFunction(`${LAST}?.readyState === 1`);
