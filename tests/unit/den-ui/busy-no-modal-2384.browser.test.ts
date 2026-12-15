import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
});

const skip = () => !browser;

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/button.css"></head>
<body><button id="go">Go</button><button id="other">Other</button>
<script type="module">
import * as kit from "/busy.js";
window.seen = { other: 0 };
kit.configureBusy({ dotsMs: 100, statusUrl: (id) => "/status/" + id });
const words = { working: "w", success: "s", failure: "f" };
kit.registerActions({
  plain: { who: "Probe", words: { en: words } },
  stepped: { who: "Probe", steps: true, words: { en: words } },
  back: { who: "Probe", mode: "reconnect", words: { en: words } },
});
document.getElementById("other").onclick = () => seen.other++;
window.go = (name, withButton, opts = {}) => {
  window.out = undefined;
  kit.busyAction(name, async (headers, progress) => {
    if (name === "stepped") progress("one");
    const r = await fetch("/probe", { method: "POST", headers });
    if (!r.ok) throw { status: r.status };
    return r.json();
  }, { button: withButton ? document.getElementById("go") : null, ...opts })
    .then((d) => { window.out = d === null ? "closed" : "done"; });
};
window.ready = true;
</script></body></html>`;

async function open(plan: [ms: number, status: number][]): Promise<Page> {
  const ctx = await browser!.newContext({ reducedMotion: "reduce" });
  const p = await ctx.newPage();
  let n = 0;
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE });
    if (u.pathname === "/probe") {
      const [ms, status] = plan[Math.min(n++, plan.length - 1)]!;
      if (ms) await new Promise((res) => setTimeout(res, ms));
      return r.fulfill({
        status,
        contentType: "application/json",
        body: "{}",
      });
    }
    const file = path.join(SRC, u.pathname.slice(1));
    if (!fs.existsSync(file)) return r.fulfill({ status: 404, body: "{}" });
    return r.fulfill({
      contentType: file.endsWith(".css") ? "text/css" : "text/javascript",
      body: fs.readFileSync(file, "utf-8"),
    });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction("window.ready === true", null, { timeout: 5000 });
  return p;
}

const dialogs = (p: Page) => p.$$eval("dialog[open]", (all) => all.length);
const state = (p: Page, s: string) =>
  p.waitForSelector(`den-busy [data-state="${s}"]`, { timeout: 5000 });

describe("issue 2384: the busy helper never opens a modal", () => {
  it("a slow request leaves no open dialog: its button carries the working state and the page stays usable", async () => {
    if (skip()) return;
    const p = await open([[900, 200]]);
    await p.evaluate(`(() => {
      window.opened = 0;
      new MutationObserver(() => {
        opened += document.querySelectorAll("dialog, den-busy").length;
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
      window.go('plain', true);
    })()`);
    expect(await dialogs(p)).toBe(0);
    expect(
      await p.$eval("#go", (b) => [
        b.getAttribute("aria-busy"),
        b.getAttribute("aria-disabled"),
        !!b.querySelector("[data-bz-dots]"),
      ]),
    ).toEqual(["true", "true", true]);
    await p.click("#other", { timeout: 1000 });
    expect(await p.evaluate("seen.other")).toBe(1);
    await p.waitForFunction("window.out === 'done'", null, { timeout: 5000 });
    expect(await p.evaluate("opened")).toBe(0);
  });

  it.each([
    ["no button", "plain", false],
    ["named steps", "stepped", true],
    ["a restart", "back", true],
  ])(
    "shows the working card, not a dialog, for %s",
    async (_n, name, button) => {
      if (skip()) return;
      const p = await open([[1500, 200]]);
      await p.evaluate(`window.go('${name}', ${button})`);
      await state(p, "working");
      expect(await dialogs(p)).toBe(0);
      expect(await p.$$("[aria-modal]")).toHaveLength(0);
      await p.click("#other", { timeout: 1000 });
      expect(await p.evaluate("seen.other")).toBe(1);
    },
  );

  it("a failure is an alert beside a usable page, with Retry that runs it again", async () => {
    if (skip()) return;
    const p = await open([
      [0, 500],
      [0, 200],
    ]);
    await p.evaluate("window.go('plain', true)");
    await state(p, "failure");
    expect(await dialogs(p)).toBe(0);
    expect(
      await p.$eval("den-busy [data-state]", (c) => c.getAttribute("role")),
    ).toBe("alert");
    await p.click("#other", { timeout: 1000 });
    expect(await p.isVisible("den-busy [data-bz-b]")).toBe(false);
    await p.click('den-busy [data-bz="details"]');
    expect(await p.isVisible("den-busy [data-bz-b]")).toBe(true);
    expect(await dialogs(p)).toBe(0);
    await p.click('den-busy [data-bz="retry"]');
    await p.waitForFunction("window.out === 'done'", null, { timeout: 5000 });
    expect(await p.$$("den-busy")).toHaveLength(0);
  });

  it("pressing the button again replaces its old failure card", async () => {
    if (skip()) return;
    const p = await open([[0, 500]]);
    await p.evaluate("window.go('plain', true)");
    await state(p, "failure");
    await p.evaluate("window.go('plain', true)");
    await state(p, "failure");
    expect(await p.$$("den-busy")).toHaveLength(1);
  });

  it("a confirm held open by its action does not swallow the card's Retry", async () => {
    if (skip()) return;
    const p = await open([
      [0, 500],
      [0, 200],
    ]);
    await p.evaluate(`(async () => {
      const kit = await import("/busy.js");
      const { holdOpen } = await import("/dialog.js");
      const d = document.createElement("dialog");
      d.id = "dlg";
      d.innerHTML = '<button type="button" id="yes">Yes</button>';
      document.body.append(d);
      d.showModal();
      const button = d.querySelector("#yes");
      holdOpen(d, () => kit.busyAction("plain", async () => {
        const r = await fetch("/probe", { method: "POST" });
        if (!r.ok) throw { status: r.status };
        return r.json();
      }, { button }), { button }).then(() => { window.out = "done"; });
    })()`);
    await state(p, "failure");
    await p.click('den-busy [data-bz="retry"]', { timeout: 2000 });
    await p.waitForFunction("window.out === 'done'", null, { timeout: 5000 });
    expect(await p.$$("den-busy")).toHaveLength(0);
  });

  it("many failures stay on the screen and scroll", async () => {
    if (skip()) return;
    const p = await open([[0, 500]]);
    await p.setViewportSize({ width: 390, height: 600 });
    await p.evaluate(`(async () => {
      const k = await import("/busy.js");
      for (let i = 0; i < 8; i++) {
        const b = document.createElement("button");
        b.textContent = String(i);
        document.body.append(b);
        k.busyAction("plain", () => Promise.reject({ status: 500 }), { button: b });
      }
    })()`);
    await p.waitForFunction(
      "document.querySelectorAll('den-busy [data-state=failure]').length === 8",
      null,
      { timeout: 5000 },
    );
    await p.waitForFunction(
      "(() => { const r = document.querySelector('[data-toasts]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()",
      null,
      { timeout: 5000 },
    );
    const box = await p.$eval("[data-toasts]", (s) => {
      const r = s.getBoundingClientRect();
      return {
        top: r.top,
        bottom: r.bottom,
        view: innerHeight,
        scrolls:
          s.scrollHeight > s.clientHeight &&
          getComputedStyle(s).overflowY === "auto",
      };
    });
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(box.view);
    expect(box.scrolls).toBe(true);
  });

  it("a next step in words shows at once, with no Try again", async () => {
    if (skip()) return;
    const p = await open([[0, 500]]);
    await p.evaluate("window.go('plain', true, { next: { label: 'x' } })");
    await state(p, "failure");
    expect(await p.isVisible("den-busy [data-bz-step]")).toBe(true);
    expect(await p.$$('den-busy [data-bz="retry"]')).toHaveLength(0);
  });

  it("keeps the card usable when the action started inside a modal pop-up", async () => {
    if (skip()) return;
    const p = await open([[0, 500]]);
    await p.evaluate(`(() => {
      const d = document.createElement("dialog");
      d.id = "dlg"; d.textContent = "x";
      document.body.append(d); d.showModal();
      window.go('plain', false);
    })()`);
    await state(p, "failure");
    await p.click('den-busy [data-bz="close"]', { timeout: 2000 });
    await p.waitForFunction("window.out === 'closed'", null, { timeout: 5000 });
    expect(await dialogs(p)).toBe(1);
  });
});
