import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
};
const browsers: Record<string, Browser> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const [name, kind] of [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ] as const)
      browsers[name] = await launchBrowser(kind);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers) });
}, 60_000);

async function kitPage(b: Browser): Promise<Page> {
  const ctx = await b.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, (r: Route) => {
    const at = new URL(r.request().url()).pathname;
    if (at === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><html><body></body></html>",
      });
    const f = path.join(SRC, at.replace(/^\/kit\//, ""));
    return fs.existsSync(f)
      ? r.fulfill({
          contentType: TYPES[path.extname(f)] ?? "text/plain",
          body: fs.readFileSync(f),
        })
      : r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  return p;
}

type Order = "on-top first" | "on-top last";

const SETUP = `async (order) => {
  const m = await import("/kit/dialog.js");
  window.dkClosed = { "needs-you": 0, other: 0 };
  const frame = (id, onTop) =>
    m.mountDialog(
      m.dialogHtml({ kind: "panel", size: "md", id, title: id, body: '<input id="' + id + '-in"><button type="button" id="' + id + '-go">Go</button>' }),
      { show: false, remove: false, ...(onTop ? { onTop: true } : {}), onClose: () => window.dkClosed[id]++ },
    );
  const needs = frame("needs-you", true);
  const other = frame("other", false);
  const type = () => (document.getElementById("needs-you-in").value = "typed");
  if (order === "on-top first") {
    needs.show();
    type();
    other.show();
  } else {
    other.show();
    needs.show();
    type();
  }
  await new Promise((r) => setTimeout(r, 50));
}`;

const READ = `() => {
  const go = document.getElementById("needs-you-go");
  const b = go.getBoundingClientRect();
  const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return {
    top: hit ? (hit.closest("dialog") || {}).id || null : null,
    open: [...document.querySelectorAll("dialog[open]")].map((d) => d.id).sort(),
    closed: window.dkClosed,
    typed: document.getElementById("needs-you-in").value,
    focusIn: document.activeElement ? (document.activeElement.closest("dialog") || {}).id || null : null,
  };
}`;

for (const engine of ["chromium", "webkit"])
  describe(`den-ui dialog onTop: a pop-up that needs the person stays above (${engine})`, () => {
    it.each<Order>(["on-top first", "on-top last"])(
      "%s: it is on top with its input and focus, and Esc closes it alone",
      async (order) => {
        const b = browsers[engine];
        if (!b) return;
        const p = await kitPage(b);
        await p.evaluate(`(${SETUP})(${JSON.stringify(order)})`);
        expect(await p.evaluate(`(${READ})()`)).toEqual({
          top: "needs-you",
          open: ["needs-you", "other"],
          closed: { "needs-you": 0, other: 0 },
          typed: "typed",
          focusIn: "needs-you",
        });
        await p.keyboard.press("Escape");
        await p.waitForFunction(
          () => !document.querySelector("dialog#needs-you[open]"),
        );
        expect(await p.evaluate(`(${READ})()`)).toMatchObject({
          open: ["other"],
          closed: { "needs-you": 1, other: 0 },
        });
        await p.context().close();
      },
      60_000,
    );
  });
