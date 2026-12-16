import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const ISLANDS = path.resolve(
  __dirname,
  "../../../src/ui/server/public/islands",
);
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [] });
});

const HTML = `<!doctype html><html><body>
<dialog id="d" open>
  <div id="a"><div data-entry="agents_resume.batch" data-dn-row="text"></div><div data-entry="restore_services_on_boot" data-dn-row="toggle"></div></div>
  <hr>
  <div id="b"><div data-entry="agents_resume.batch" data-dn-row="text"></div><div data-entry="restore_services_on_boot" data-dn-row="toggle"></div></div>
</dialog>
<script type="module">
import { mountOverlay } from "/islands/settings.js";
const key = ["settings"];
window.queued = [];
document.getElementById("d")._dnQueue = (row, id, value) => window.queued.push({ id, value });
const load = async () => {
  const d = await (await fetch("/api/settings")).json();
  return { rows: [
    { kind: "text", id: "agents_resume.batch", label: "Agents restarted at a time", type: "number", value: String(d["agents_resume.batch"]), min: 0, max: 1000 },
    { kind: "toggle", id: "restore_services_on_boot", label: "Bring back services", checked: d.restore_services_on_boot },
  ] };
};
window.save = async (patch) => {
  const saved = await window.denQuery.save(key, async () => {
    await fetch("/api/settings", { method: "POST", body: JSON.stringify(patch) });
    return load();
  })(null);
  return saved;
};
const rowsOf = (d) => d.rows;
mountOverlay(document.querySelector("#a"), { pane: "a", key, load, rowsOf });
mountOverlay(document.querySelector("#b"), { pane: "b", key, load, rowsOf });
</script></body></html>`;

async function open(): Promise<{
  p: Page;
  reads: () => number;
  posts: unknown[];
}> {
  const ctx = await browser!.newContext();
  const p = await ctx.newPage();
  let data: Record<string, unknown> = {
    "agents_resume.batch": 4,
    restore_services_on_boot: true,
  };
  let reads = 0;
  const posts: unknown[] = [];
  await p.route("http://den.test/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/")
      return route.fulfill({ contentType: "text/html", body: HTML });
    if (u.pathname.startsWith("/islands/"))
      return route.fulfill({
        contentType: "text/javascript",
        body: fs.readFileSync(path.join(ISLANDS, path.basename(u.pathname))),
      });
    if (u.pathname === "/api/settings") {
      if (route.request().method() === "POST") {
        const patch = JSON.parse(route.request().postData() ?? "{}");
        posts.push(patch);
        data = { ...data, ...patch };
      } else reads++;
      return route.fulfill({ json: data });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await p.goto("http://den.test/");
  await p.waitForSelector("#a input[type=number]");
  await p.waitForSelector("#b input[type=number]");
  return { p, reads: () => reads, posts };
}

const num = (p: Page, where: "a" | "b") =>
  p.inputValue(`#${where} input[type=number]`);

describe("2947: a setting saved in one place shows at once everywhere", () => {
  it("both places read once and show the same value", async () => {
    if (!browser) return;
    const { p, reads } = await open();
    expect(await num(p, "a")).toBe("4");
    expect(await num(p, "b")).toBe("4");
    expect(reads()).toBe(1);
    await p.context().close();
  });

  it("an edit is queued for the footer, and nothing is sent until the footer saves", async () => {
    if (!browser) return;
    const { p, posts } = await open();
    await p.fill("#a input[type=number]", "9");
    await p.click('#a input[role="switch"]', { force: true });
    expect(await p.evaluate(() => (window as any).queued)).toEqual([
      { id: "agents_resume.batch", value: 9 },
      { id: "restore_services_on_boot", value: false },
    ]);
    expect(posts).toEqual([]);
    await p.context().close();
  });

  it("a save through the client shows in the other place with no reload and no second read", async () => {
    if (!browser) return;
    const { p, reads, posts } = await open();
    expect(await num(p, "b")).toBe("4");
    await p.evaluate(() => (window as any).save({ "agents_resume.batch": 8 }));
    await p.waitForFunction(
      () =>
        (document.querySelector("#b input[type=number]") as HTMLInputElement)
          .value === "8",
    );
    expect(await num(p, "a")).toBe("8");
    expect(posts).toEqual([{ "agents_resume.batch": 8 }]);
    expect(reads()).toBe(2);
    await p.context().close();
  });

  it("a saved toggle is shown in the other place", async () => {
    if (!browser) return;
    const { p } = await open();
    await p.evaluate(() =>
      (window as any).save({ restore_services_on_boot: false }),
    );
    await p.waitForFunction(
      () =>
        !(document.querySelector('#b input[role="switch"]') as HTMLInputElement)
          .checked,
    );
    await p.context().close();
  });
});
