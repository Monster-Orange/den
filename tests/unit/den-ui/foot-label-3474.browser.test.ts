import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
let browser: Browser | null = null;

const REPORT = '<button type="button" class="den-btn">Report</button>';
const ACTIONS = [{ label: "Save", value: "ok", kind: "primary" }, { label: "Cancel", value: "cancel" }];
const load = (body: string) => `(async () => {
  const { dialogFrame, dialogHtml, mountDialog } = await import("./dialog.js");
  const { openPopover } = await import("./popover.js");
  ${body}
})()`;
const MAKE = {
  "plain-confirm": load(`const t = document.createElement("template");
    t.innerHTML = dialogHtml({ title: "Delete?", report: ${JSON.stringify(REPORT)}, actions: ${JSON.stringify(ACTIONS)} });
    mountDialog(t.content.firstElementChild).show();`),
  popover: load(`openPopover(document.body.querySelector("button"), { label: "Share",
    content: '<div class="dk-ft">' + ${JSON.stringify(REPORT)} + '<button type="button" class="den-btn">Close</button></div>' });`),
  bottom: load(`mountDialog(dialogFrame({ title: "Allow?", className: "dk-bottom", report: ${JSON.stringify(REPORT)}, actions: ${JSON.stringify(ACTIONS)} })).show();`),
};

beforeAll(async () => {
  try {
    const { webkit } = await import("playwright");
    browser = await launchBrowser(webkit);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
}, 60_000);

type Made = "plain-confirm" | "popover" | "bottom";

const FOOT: Record<string, string[]> = {
  confirm: ["Report an issue", "Cancel", "Delete"],
  form: ["Report an issue", "Cancel", "Create"],
  long: ["Report an issue", "Got it"],
  settings: ["Report an issue"],
  "plain-confirm": ["Report", "Cancel", "Save"],
  popover: ["Report", "Close"],
  bottom: ["Report", "Cancel", "Save"],
};

async function footSizes(which: string, width: number, made?: Made) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
    ...(made === "bottom" ? { hasTouch: true, isMobile: true } : {}),
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, (r: Route) => {
    const f = path.join(SRC, new URL(r.request().url()).pathname.replace(/^\/kit\//, ""));
    return fs.existsSync(f) ? r.fulfill({ contentType: TYPES[path.extname(f)] ?? "text/plain", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.goto(made ? `${ORIGIN}/kit/popups.html` : `${ORIGIN}/kit/popups.html?open=${which}`);
  if (made) await p.evaluate(MAKE[made]);
  await p.getByRole("dialog").or(p.getByRole("alertdialog")).waitFor();
  const dialog = p.getByRole("dialog").or(p.getByRole("alertdialog"));
  const got = new Set<string>();
  for (const name of FOOT[made ?? which]!) {
    const b = dialog.getByRole("button", { name, exact: true });
    got.add(await b.evaluate((e) => getComputedStyle(e).fontSize));
  }
  await ctx.close();
  return [...got];
}

describe("issue 3474: every button in a foot has the same label size (webkit)", () => {
  for (const width of [390, 1280]) {
    for (const which of ["confirm", "form", "long"])
      it(`${which} at ${width}: one label size`, async () => {
        if (!browser) return;
        expect(await footSizes(which, width)).toEqual(["13px"]);
      });

    for (const made of ["plain-confirm", "popover", "bottom"] as const)
      it(`${made} at ${width}: one label size`, async () => {
        if (!browser) return;
        expect(await footSizes(made, width, made)).toEqual(["13px"]);
      });
  }

  it("the gallery's Report is the kit's own, as a product's is", async () => {
    if (!browser) return;
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.route(`${ORIGIN}/**`, (r: Route) => {
      const f = path.join(SRC, new URL(r.request().url()).pathname.replace(/^\/kit\//, ""));
      return fs.existsSync(f) ? r.fulfill({ contentType: TYPES[path.extname(f)] ?? "text/plain", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
    });
    await p.goto(`${ORIGIN}/kit/popups.html?open=confirm`);
    const report = p.getByRole("alertdialog").or(p.getByRole("dialog")).getByRole("button", { name: /^Report/ });
    expect(await report.getAttribute("data-dk-report-open")).not.toBeNull();
    await ctx.close();
  });
});
