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
<div id="a"></div><hr><div id="b"></div>
<script type="module">
import { mountPane } from "/islands/settings.js";
const key = ["settings"];
const load = async () => (await fetch("/api/settings")).json();
const save = async (changes) => {
  const patch = Object.fromEntries(changes.map((c) => [c.id, c.value]));
  return (await fetch("/api/settings", { method: "POST", body: JSON.stringify(patch) })).json();
};
const words = { save: "Save", cancel: "Cancel", saving: "Saving", saved: "Saved", failed: "Not saved" };
const rowsOf = (d, ro) => [
  { kind: "text", id: "agents_resume.batch", label: "Agents restarted at a time", type: "number", value: String(d["agents_resume.batch"]), min: 0, max: 1000, readOnly: ro },
  { kind: "toggle", id: "restore_services_on_boot", label: "Bring back services", checked: d.restore_services_on_boot, readOnly: ro },
];
mountPane(document.querySelector("#a"), { key, load, save, words, rowsOf: (d) => rowsOf(d, false) });
mountPane(document.querySelector("#b"), { key, load, save, words, rowsOf: (d) => rowsOf(d, true) });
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

  it("Save and Cancel start disabled and wake on an edit; Cancel puts the old value back", async () => {
    if (!browser) return;
    const { p, posts } = await open();
    expect(await p.isDisabled('#a [data-act="save"]')).toBe(true);
    expect(await p.isDisabled('#a [data-act="cancel"]')).toBe(true);
    await p.fill("#a input[type=number]", "9");
    expect(await p.isDisabled('#a [data-act="save"]')).toBe(false);
    await p.click('#a [data-act="cancel"]');
    expect(await num(p, "a")).toBe("4");
    expect(posts).toEqual([]);
    await p.context().close();
  });

  it("Save sends the change once, and the other place shows it with no reload and no second read", async () => {
    if (!browser) return;
    const { p, reads, posts } = await open();
    await p.fill("#a input[type=number]", "8");
    expect(await num(p, "b")).toBe("4");
    await p.click('#a [data-act="save"]');
    await p.waitForFunction(
      () =>
        (document.querySelector("#b input[type=number]") as HTMLInputElement)
          .value === "8",
    );
    expect(posts).toEqual([{ "agents_resume.batch": 8 }]);
    expect(reads()).toBe(1);
    expect(await p.isDisabled('#a [data-act="save"]')).toBe(true);
    await p.context().close();
  });

  it("a toggle edited in place saves with the footer, and is shown as changed in the other place", async () => {
    if (!browser) return;
    const { p, posts } = await open();
    await p.click('#a input[role="switch"]', { force: true });
    await p.click('#a [data-act="save"]');
    await p.waitForFunction(
      () =>
        !(document.querySelector('#b input[role="switch"]') as HTMLInputElement)
          .checked,
    );
    expect(posts).toEqual([{ restore_services_on_boot: false }]);
    await p.context().close();
  });
});
