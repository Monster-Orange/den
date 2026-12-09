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

const PAGE = (lang: string) => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/button.css">
<link rel="stylesheet" href="/busy.css">
<link rel="stylesheet" href="/toast.css"></head>
<body>
<div id="pane"><button id="go" data-den-action="resolve:1">Resolve</button></div>
<button id="other">Other</button>
<script type="module">
import * as action from "/action.js";
import * as toast from "/toast.js";
window.seen = { done: [], fail: [], undo: [], other: 0 };
action.configureAction({ delays: [20, 40, 80] });
document.getElementById("other").onclick = () => seen.other++;
window.opts = {};
window.press = (extra = {}) => {
  const { withUndo, success, refusal, ...rest } = extra;
  window.out = undefined;
  action.runAction({
    key: "resolve:1",
    button: document.getElementById("go"),
    run: ({ id, signal }) =>
      fetch("/probe", { method: "POST", headers: { "X-Probe-Id": id }, signal }),
    failure: async (e) => "NOPE " + (e.response ? (await e.response.clone().json()).why : "offline"),
    next: refusal ? () => ({ label: "SEE", href: "/why" }) : undefined,
    success: success ? "YEP" : undefined,
    undo: withUndo ? (o) => { seen.undo.push(o.error ? "error" : "result"); } : undefined,
    onDone: () => seen.done.push(1),
    onFail: (e) => seen.fail.push(e.status ?? "network"),
    ...rest,
  }).then((o) => { window.out = o.ok ? "ok" : "failed"; });
};
document.getElementById("go").onclick = () => window.press(window.opts);
window.action = action;
window.toast = toast;
window.ready = true;
</script></body></html>`;

type Step = [ms: number, status: number | "drop"];

async function open(
  plan: Step[],
  lang = "en",
): Promise<{ p: Page; ids: string[] }> {
  const ctx = await browser!.newContext({ reducedMotion: "reduce" });
  const p = await ctx.newPage();
  const ids: string[] = [];
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE(lang) });
    if (u.pathname === "/probe") {
      ids.push(r.request().headers()["x-probe-id"] ?? "");
      const [ms, status] = plan[Math.min(ids.length - 1, plan.length - 1)]!;
      if (ms >= 60_000) return;
      if (ms) await new Promise((res) => setTimeout(res, ms));
      if (status === "drop") return r.abort("connectionreset");
      return r.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ why: "full" }),
      });
    }
    const file = path.join(SRC, u.pathname.slice(1));
    if (!fs.existsSync(file)) return r.fulfill({ status: 404, body: "" });
    return r.fulfill({
      contentType: file.endsWith(".css") ? "text/css" : "text/javascript",
      body: fs.readFileSync(file, "utf-8"),
    });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction("window.ready === true", null, { timeout: 5000 });
  return { p, ids };
}

const finished = (p: Page) =>
  p.waitForFunction("window.out !== undefined", null, { timeout: 5000 });

const attrs = (p: Page, sel: string) =>
  p.$eval(sel, (b) => ({
    busy: b.getAttribute("aria-busy"),
    off: b.getAttribute("aria-disabled"),
  }));

const toasts = (p: Page) =>
  p.$$eval("[data-toast]", (all) =>
    all.map((t) => ({
      kind: t.getAttribute("data-toast"),
      role: t.getAttribute("role"),
      buttons: [...t.querySelectorAll("[data-toast-btn]")].map((b) =>
        b.getAttribute("data-toast-btn"),
      ),
    })),
  );

const notices = (p: Page) =>
  p.$$eval("den-busy [data-bz-card]", (all) =>
    all.map((c) => ({
      state: c.getAttribute("data-state"),
      role: c.getAttribute("role"),
      buttons: [...c.querySelectorAll("[data-bz-ft] [data-bz]")].map((b) =>
        b.getAttribute("data-bz"),
      ),
      link: c.querySelector("[data-bz-ft] a")?.getAttribute("href") ?? null,
    })),
  );

const press = (p: Page, extra: object = {}) =>
  p.evaluate(`window.press(${JSON.stringify(extra)})`);

describe("issue 2384: an action button runs headless", () => {
  it("holds its button at once, leaves the rest usable, opens no dialog, and ignores a second press", async () => {
    if (skip()) return;
    const { p, ids } = await open([[400, 200]]);
    await p.click("#go");
    expect(await attrs(p, "#go")).toEqual({ busy: "true", off: "true" });
    await p.click("#other");
    await p.click("#go", { force: true });
    await p.evaluate("window.press()");
    expect(await p.evaluate("seen.other")).toBe(1);
    expect(await p.$$("dialog")).toHaveLength(0);
    expect(await p.evaluate("action.actionState('resolve:1')")).toBe("pending");
    await finished(p);
    expect(ids).toHaveLength(1);
    expect(await attrs(p, "#go")).toEqual({ busy: null, off: null });
    expect(await toasts(p)).toEqual([]);
    expect(await p.evaluate("action.actionState('resolve:1')")).toBeNull();
  });

  it("shows a brief toast on success only when the page asks for one", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await p.evaluate("window.press({ success: true })");
    await finished(p);
    expect(await toasts(p)).toEqual([
      { kind: "ok", role: "status", buttons: [] },
    ]);
  });

  it("retries a repeat-safe action with backoff and says nothing when it then works", async () => {
    if (skip()) return;
    const { p, ids } = await open([
      [0, 503],
      [0, "drop"],
      [0, 200],
    ]);
    const started = Date.now();
    await press(p, { idempotent: true });
    await finished(p);
    expect(Date.now() - started).toBeGreaterThanOrEqual(60);
    expect(ids).toHaveLength(3);
    expect(ids[1]).not.toBe(ids[0]);
    expect(ids[2]).toBe(ids[1]);
    expect(await p.evaluate("window.out")).toBe("ok");
    expect(await notices(p)).toEqual([]);
  });

  it("after the last retry shows the failure notice, whose Try again runs it again", async () => {
    if (skip()) return;
    const { p, ids } = await open([
      [0, 500],
      [0, 500],
      [0, 500],
      [0, 200],
    ]);
    await press(p, { idempotent: true });
    await finished(p);
    expect(ids).toHaveLength(3);
    expect(await p.evaluate("seen.fail")).toEqual([500]);
    expect(await attrs(p, "#go")).toEqual({ busy: null, off: null });
    expect(await p.evaluate("action.actionState('resolve:1')")).toBe("failed");
    expect(await notices(p)).toEqual([
      {
        state: "failure",
        role: "alert",
        buttons: ["details", "retry"],
        link: null,
      },
    ]);
    expect(await p.textContent("den-busy h2")).toBe("NOPE full");
    expect(await p.$$("dialog")).toHaveLength(0);
    await p.click('den-busy [data-bz="retry"]');
    await p.waitForFunction("seen.done.length === 1", null, { timeout: 5000 });
    expect(ids).toHaveLength(4);
    expect(await notices(p)).toEqual([]);
    expect(await p.evaluate("action.actionState('resolve:1')")).toBeNull();
  });

  it.each([
    ["an action not marked repeat-safe", [[0, 500]] as Step[], {}],
    ["a 4xx answer", [[0, 403]] as Step[], { idempotent: true }],
  ])(
    "sends once for %s, and still offers Try again",
    async (_n, plan, extra) => {
      if (skip()) return;
      const { p, ids } = await open(plan);
      await press(p, extra);
      await finished(p);
      expect(ids).toHaveLength(1);
      expect(await notices(p)).toMatchObject([
        { buttons: ["details", "retry"] },
      ]);
    },
  );

  it("a refusal has no Try again, only its link", async () => {
    if (skip()) return;
    const { p, ids } = await open([[0, 500]]);
    await press(p, { idempotent: true, refusal: true });
    await finished(p);
    expect(ids).toHaveLength(1);
    expect(await notices(p)).toEqual([
      { state: "failure", role: "alert", buttons: ["details"], link: "/why" },
    ]);
  });

  it("gives up on a call with no answer", async () => {
    if (skip()) return;
    const { p } = await open([[60_000, 200]]);
    await press(p, { timeoutMs: 150 });
    await finished(p);
    expect(await p.evaluate("seen.fail")).toEqual(["network"]);
    expect(await notices(p)).toMatchObject([{ buttons: ["details", "retry"] }]);
  });

  it("offers Undo when the action supplies one, after a failure and after a success", async () => {
    if (skip()) return;
    const { p } = await open([
      [0, 403],
      [0, 200],
    ]);
    await press(p, { withUndo: true });
    await finished(p);
    expect(await notices(p)).toMatchObject([
      { buttons: ["details", "undo", "retry"] },
    ]);
    await p.click('den-busy [data-bz="undo"]');
    await p.waitForFunction("seen.undo.length === 1", null, { timeout: 5000 });
    expect(await notices(p)).toEqual([]);
    await press(p, { withUndo: true });
    await finished(p);
    expect(await toasts(p)).toEqual([
      { kind: "ok", role: "status", buttons: ["undo", "close"] },
    ]);
    await p.click('[data-toast-btn="undo"]');
    await p.waitForFunction("seen.undo.length === 2", null, { timeout: 5000 });
    expect(await p.evaluate("seen.undo")).toEqual(["error", "result"]);
  });

  it("runs the actions of one lane one after another", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await p.evaluate(`(() => {
      window.order = [];
      const run = (name, ms) => () => new Promise((r) => {
        order.push("start " + name);
        setTimeout(() => { order.push("end " + name); r({}); }, ms);
      });
      action.runAction({ key: "a", lane: "doc:1", run: run("a", 80) });
      action.runAction({ key: "b", lane: "doc:1", run: run("b", 5) });
    })()`);
    await p.waitForFunction("order.length === 4", null, { timeout: 5000 });
    expect(await p.evaluate("order")).toEqual([
      "start a",
      "end a",
      "start b",
      "end b",
    ]);
  });

  it("opens the approval page for a held answer", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await p.evaluate(`(async () => {
      const busy = await import("/busy.js");
      window.opened = [];
      busy.configureBusy({ open: (u) => opened.push(u) });
      await action.runAction({ key: "h", run: () => ({ held: { url: "/approve/1" } }) });
    })()`);
    await p.waitForFunction("opened.length === 1", null, { timeout: 5000 });
    expect(await p.evaluate("opened")).toEqual(["/approve/1"]);
  });

  it("survives an in-page navigation: a re-drawn button is still working and the action finishes", async () => {
    if (skip()) return;
    const { p, ids } = await open([[500, 200]]);
    await p.click("#go");
    await p.evaluate(`(() => {
      const pane = document.getElementById("pane");
      pane.innerHTML = "<p>another tab</p>";
      history.pushState({}, "", "/#elsewhere");
    })()`);
    await p.evaluate(`document.getElementById("pane").innerHTML =
      '<button id="again" data-den-action="resolve:1">Resolve</button>'`);
    await p.waitForFunction(
      `document.getElementById("again").getAttribute("aria-busy") === "true"`,
      null,
      { timeout: 2000 },
    );
    await finished(p);
    expect(ids).toHaveLength(1);
    expect(await p.evaluate("seen.done.length")).toBe(1);
    expect(await attrs(p, "#again")).toEqual({ busy: null, off: null });
  });

  it("keeps Try again clickable over an open modal pop-up", async () => {
    if (skip()) return;
    const { p, ids } = await open([
      [0, 403],
      [0, 200],
    ]);
    await p.evaluate(`(() => {
      const d = document.createElement("dialog");
      d.id = "dlg";
      d.textContent = "x";
      document.body.append(d);
      d.showModal();
      window.press();
    })()`);
    await finished(p);
    await p.click('den-busy [data-bz="retry"]', { timeout: 2000 });
    await p.waitForFunction("seen.done.length === 1", null, { timeout: 5000 });
    expect(ids).toHaveLength(2);
  });

  it.each(["en", "es", "ja"])(
    "names the notice's buttons in %s from the kit",
    async (lang) => {
      if (skip()) return;
      const { p } = await open([[0, 403]], lang);
      await press(p, { withUndo: true });
      await finished(p);
      const shown = await p.$$eval("den-busy [data-bz-ft] [data-bz]", (all) =>
        all.map((b) => b.textContent?.trim() ?? ""),
      );
      const want = (await p.evaluate(`(async () => {
        const { BUSY_WORDS } = await import("/busy-words.js");
        const l = ${JSON.stringify(lang)};
        return [BUSY_WORDS[l].details, toast.TOAST_WORDS[l].undo, BUSY_WORDS[l].retry, toast.TOAST_WORDS[l].retry];
      })()`)) as string[];
      expect(shown).toEqual(want.slice(0, 3));
      expect(want[3]).toBe(want[2]);
    },
  );
});

describe("issue 2384: the kit toast", () => {
  it("stacks, replaces one with the same id, keeps an error and drops a plain one", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await p.clock.install();
    await p.evaluate(`(() => {
      toast.showToast({ id: "a", text: "1", kind: "error" });
      toast.showToast({ id: "b", text: "2" });
      toast.showToast({ id: "b", text: "3" });
    })()`);
    expect((await toasts(p)).map((t) => t.kind)).toEqual(["error", "ok"]);
    await p.clock.runFor(60_000);
    expect((await toasts(p)).map((t) => t.kind)).toEqual(["error"]);
    await p.click('[data-toast-btn="close"]');
    expect(await toasts(p)).toEqual([]);
  });

  it("waits while the pointer or focus is on a toast with an action", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await p.clock.install();
    await p.evaluate(
      `toast.showToast({ text: "1", actions: [{ key: "undo", run() {} }] })`,
    );
    await p.hover("[data-toast]");
    await p.clock.runFor(60_000);
    expect(await toasts(p)).toHaveLength(1);
    await p.mouse.move(0, 0);
    await p.clock.runFor(60_000);
    expect(await toasts(p)).toEqual([]);
  });
});

describe("issue 2384: what Den's pages need from the toast and busy", () => {
  it("a copy action writes the text and the toast stays, with its lines and a close", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await p.evaluate(`(() => {
      window.copied = [];
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (t) => window.copied.push(t) },
      });
      window.toast.showToast({
        text: "x",
        ms: 0,
        lines: [{ text: "a: b", data: { skipped: "a", why: "held" } }],
        actions: [{ key: "copy", copy: "cd /tmp/x" }],
      });
    })()`);
    const el = p.locator("[data-toasts] [data-toast]");
    await el.locator('[data-toast-btn="copy"]').click();
    expect(await p.evaluate("window.copied")).toEqual(["cd /tmp/x"]);
    expect(
      await el.locator("[data-skipped]").getAttribute("data-skipped"),
    ).toBe("a");
    expect(await el.locator("[data-why]").getAttribute("data-why")).toBe(
      "held",
    );
    await el.locator('[data-toast-btn="close"]').click();
    expect(await el.count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("a field that waits is marked busy and keeps its own content", async () => {
    if (skip()) return;
    const { p } = await open([[60_000, 200]]);
    const state = await p.evaluate(`(async () => {
      const s = document.createElement("select");
      s.id = "pick";
      s.innerHTML = "<option>one</option><option>two</option>";
      document.body.append(s);
      window.press({ key: "field:1", button: s });
      await new Promise((r) => queueMicrotask(r));
      return {
        busy: s.getAttribute("aria-busy"),
        kids: [...s.children].map((c) => c.tagName),
      };
    })()`);
    expect(state).toEqual({ busy: "true", kids: ["OPTION", "OPTION"] });
    await p.context().close();
  }, 60_000);
});

describe("issue 2384: a toast and a pop-up opened after it", () => {
  it("the toast moves above the modal, so its button still works", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await p.evaluate(`(() => {
      window.pressed = 0;
      window.toast.showToast({
        text: "x",
        actions: [{ key: "undo", run: () => window.pressed++ }],
      });
      const d = document.createElement("dialog");
      d.innerHTML = "<p>after</p>";
      d.style.cssText = "width:100vw;height:100vh;max-width:none;max-height:none";
      document.body.append(d);
      d.showModal();
    })()`);
    await p.locator('[data-toast-btn="undo"]').click({ timeout: 5000 });
    expect(await p.evaluate("window.pressed")).toBe(1);
    await p.context().close();
  }, 60_000);
});
