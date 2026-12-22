import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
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

const head = [
  "tokens",
  "base",
  "dialog",
  "button",
  "dialog-nav",
  "settings-shell",
  "switch",
  "setting-row",
]
  .map((c) => `<link rel="stylesheet" href="/${c}.css">`)
  .join("");
const html = (withEntries: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${head}
</head><body><script type="module">
import { mountSettingsShell } from "/settings-shell.js";
const WITH = ${withEntries};
const text = (id, label) => ({ kind: "text", id, label, value: "" });
const COMPANY = [text("co.name", "Name"), text("co.website", "Website")];
const PEOPLE = [text("pp.invite", "Invite by email"), text("pp.site", "Old website")];
const entriesFor = (rows) => WITH ? { entries: rows.map((r) => ({ id: r.id, label: r.label })) } : {};
const link = (id, title, rows) => ({ id, title, href: "/?settings=" + id, ...entriesFor(rows) });
const OWN = [{ id: "server", title: "Server", rows: [text("srv.port", "Port")] }];
const OTHER = [
  { id: "people", title: "People", rows: PEOPLE },
  { id: "company", title: "Company", rows: COMPANY },
];
const spec = (pane) => {
  const co = OTHER.some((p) => p.id === pane);
  return {
    kind: "settings", title: "Settings", base: "/", closeHref: "/",
    current: co ? pane : "server",
    nav: {
      level: co ? "co" : "den",
      levels: [
        { id: "den", label: "This Den", panes: [{ id: "server", title: "Server", href: "/?settings=server" }] },
        { id: "co", label: "Company", panes: [link("people", "People", PEOPLE), link("company", "Company", COMPANY)] },
      ],
    },
    panes: co ? OTHER : OWN,
  };
};
window.shell = mountSettingsShell({ kind: "settings", src: async (pane) => spec(pane) });
</script></body></html>`;

async function openPage(
  browser: Browser,
  width: number,
  entries = true,
): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width, height: 860 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ contentType: "text/html", body: html(entries) });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction("window.shell");
  await p.evaluate("window.shell.open('server')");
  await p
    .locator("dialog[data-dn-wired][open] nav[data-dn-level]")
    .waitFor({ timeout: 10_000 });
  return p;
}

const sections = (p: Page) =>
  p.$$eval('dialog[open] [id$="-lv-co"] > *', (els) =>
    els
      .filter((e) => !(e as HTMLElement).hidden)
      .map((e) =>
        e.hasAttribute("data-entry")
          ? `hit:${e.getAttribute("data-entry")}`
          : `section:${e.getAttribute("href")}`,
      ),
  );
const box = (p: Page) => p.getByRole("searchbox");
const type = (p: Page, q: string) => box(p).fill(q);
const hit = (p: Page, id: string) =>
  p.locator(`dialog[open] nav a[data-entry="${id}"]`);
const landed = async (p: Page, pane: string, entry: string) => {
  const at = () =>
    p.evaluate(() => [
      document.querySelector("dialog[open]")?.getAttribute("data-dn-current"),
      document.activeElement
        ?.closest("[data-entry]:not(a)")
        ?.getAttribute("data-entry"),
    ]);
  await p
    .waitForFunction(
      (id) =>
        document.activeElement
          ?.closest("[data-entry]:not(a)")
          ?.getAttribute("data-entry") === id,
      entry,
      { timeout: 5_000 },
    )
    .catch(() => {});
  expect(await at()).toEqual([pane, entry]);
};

describe.each(["chromium", "webkit"])(
  "issue 3375: Settings search finds a field in a section of another level, in %s",
  (name) => {
    const skip = () => !browsers[name];

    it("lists the field under its section, best match first, with the section named", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name]!, 1100);
      await type(p, "website");
      expect(await sections(p)).toEqual([
        "section:/?settings=people",
        "hit:pp.site",
        "section:/?settings=company",
        "hit:co.website",
      ]);
      expect(await hit(p, "co.website").textContent()).toContain("Company");
      await type(p, "name");
      expect(await sections(p)).toEqual([
        "section:/?settings=company",
        "hit:co.name",
      ]);
      await p.context().close();
    }, 60_000);

    it("opens the section and focuses the field, by click", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name]!, 1100);
      await type(p, "website");
      await hit(p, "co.website").click();
      await landed(p, "company", "co.website");
      await p.context().close();
    }, 60_000);

    it("opens a focused hit with Enter", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name]!, 1100);
      await type(p, "name");
      await hit(p, "co.name").press("Enter");
      await landed(p, "company", "co.name");
      await p.context().close();
    }, 60_000);

    it("shows the empty line when nothing matches, and clearing brings the tree back", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name]!, 1100);
      const before = await sections(p);
      await type(p, "website");
      await type(p, "zzz");
      expect(await p.locator("dialog[open] nav[data-dn-level] p").count()).toBe(
        1,
      );
      await type(p, "website");
      await type(p, "");
      expect(await sections(p)).toEqual(before);
      expect(await p.locator("dialog[open] nav a[data-entry]").count()).toBe(0);
      await p.context().close();
    }, 60_000);

    it("changes nothing for a consumer that passes no entries", async () => {
      if (skip()) return;
      const p = await openPage(browsers[name]!, 1100, false);
      await type(p, "website");
      expect(await sections(p)).toEqual([]);
      await type(p, "peop");
      expect(await sections(p)).toEqual(["section:/?settings=people"]);
      await p.context().close();
    }, 60_000);
  },
);
