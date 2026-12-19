import type { BrowserContext, Page } from "playwright";

const WATCH = `(() => {
  const wire = (window.__wire = { socks: [], opens: 0, closes: 0, sends: 0, clicks: [], caughtUp: 0 });
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    constructor(url, protocols) {
      super(url, protocols);
      if (!String(url).includes("/io")) return;
      wire.socks.push(this);
      this.addEventListener("open", () => wire.opens++);
      this.addEventListener("close", () => wire.closes++);
      this.addEventListener("message", (e) => {
        if (typeof e.data !== "string" || !e.data.includes('"caught-up"')) return;
        requestAnimationFrame(() => requestAnimationFrame(() => wire.caughtUp++));
      });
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

const DESCRIBE = `(() => {
  const wire = window.__wire;
  const last = ${LAST};
  const state = last ? ["connecting", "open", "closing", "closed"][last.readyState] : "none";
  return \`sock=\${state} opens=\${wire.opens} closes=\${wire.closes} sends=\${wire.sends} clicks=\${wire.clicks.join(",")}\`;
})()`;

export const watchPaneWire = (ctx: BrowserContext) =>
  ctx.addInitScript({ content: WATCH });

export const markPaneWire = (p: Page) =>
  p.evaluate("window.__wire.sends = 0; window.__wire.clicks = [];");

export const paneWire = (p: Page) => p.evaluate<string>(DESCRIBE);

export const clickedPaneWire = (p: Page, key: string) =>
  p.waitForFunction(`window.__wire.clicks.includes(${JSON.stringify(key)})`);

export const clickKeyOnClosedSocket = (p: Page, button: string) =>
  p.evaluate<string>(`(() => {
    const wire = window.__wire;
    wire.sends = 0;
    wire.clicks = [];
    ${LAST}.close(4000, "test");
    document.querySelector(${JSON.stringify(button)}).click();
    return ${DESCRIBE};
  })()`);

export const paneSocketOpen = (p: Page) =>
  p.waitForFunction(`${LAST}?.readyState === 1`);

export const closePaneSocket = (p: Page) =>
  p.evaluate(`${LAST}?.close(4000, "test")`);

export const paneCaughtUp = (p: Page, times: number) =>
  p.waitForFunction(`window.__wire.caughtUp >= ${times}`);
