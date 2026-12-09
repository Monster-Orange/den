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

const head = ["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"]
  .map((c) => `<link rel="stylesheet" href="/${c}.css">`)
  .join("");
const page = (script: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${head}
</head><body><div id="host"></div><script type="module">${script}</script></body></html>`;

const SHELL = page(`
import { mountSettingsShell } from "/settings-shell.js";
const PROJECTS = [{ id: "pa", label: "Alpha" }, { id: "pb", label: "Beta" }];
const TITLES = { general: "General", agents: "Agents", other: "Other" };
const spec = (pane, project) => {
  const den = pane === "access";
  const ids = den ? ["access"] : ["general", "agents", "other"];
  return {
    kind: "settings", title: "Settings", base: "/", closeHref: "/", current: pane || "general",
    nav: {
      levels: [{ id: "den", label: "This Den", panes: [{ id: "access", title: "Access", terms: "zeb", href: "/home?settings=access" }] }],
      projects: { label: "Projects", items: PROJECTS, panes: ["general", "agents", "other"].map((id) => ({ id, title: TITLES[id] })), href: "/home?settings={pane}&project={project}" },
      level: den ? "den" : "project", project: den ? null : project,
    },
    panes: ids.map((id) => ({ id, title: TITLES[id] || "Access", terms: id === "other" ? "" : "zeb",
      rows: [{ kind: "toggle", id: "row-" + id, label: (id === "other" ? "Plain " : "Zebra ") + id, value: false }] })),
  };
};
window.shell = mountSettingsShell({ kind: "settings", src: async (pane, ctx) => spec(pane, ctx.project) });
`);

const FLAT = page(`
import { dialogNavHtml, hydrateDialogNav } from "/dialog-nav.js";
document.getElementById("host").innerHTML = dialogNavHtml({
  id: "dn-flat", title: "Account", param: "account", base: "/", closeHref: "/",
  panes: [{ id: "one", title: "One", terms: "zeb", body: "<p>1</p>" }, { id: "two", title: "Two", terms: "zeb", body: "<p>2</p>" }, { id: "three", title: "Three", body: "<p>3</p>" }],
});
hydrateDialogNav(document.getElementById("host").firstElementChild);
`);

async function openPage(browser: Browser, url: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({ contentType: f.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(SRC, f), "utf-8") });
    return r.fulfill({ contentType: "text/html", body: u.pathname === "/flat" ? FLAT : SHELL });
  });
  await p.goto(`${ORIGIN}${url}`);
  await p.locator("[data-dn-wired]").getByRole("searchbox").waitFor({ timeout: 10_000 });
  return p;
}

const field = (p: Page) => p.getByRole("searchbox");
const found = async (p: Page) => ({
  q: await field(p).inputValue(),
  rows: await p
    .locator("nav a[data-pane]:not([data-entry]):visible, nav a[data-dn-to]:visible")
    .evaluateAll((a) => a.map((e) => (e as HTMLElement).dataset.pane || new URL((e as HTMLAnchorElement).href).searchParams.get("settings"))),
  hits: await p.locator("a[data-entry]:visible").evaluateAll((a) => a.map((e) => (e as HTMLElement).dataset.entry)),
});
const current = (p: Page) => p.locator("section[data-pane]:visible").getAttribute("data-pane");
const row = (p: Page, pane: string) => p.locator(`a[data-pane="${pane}"]:not([data-entry]):visible`);

for (const engine of ["chromium", "webkit"])
  describe(`den-ui settings: the search stays after a side-list pick (${engine}, issue 2412)`, () => {
    const skip = () => !browsers[engine];
    const settings = async () => {
      const p = await openPage(browsers[engine]!, "/home?settings=general&project=pa");
      await field(p).fill("zeb");
      return p;
    };

    it("keeps the query and the results after picking a section", async () => {
      if (skip()) return;
      const p = await settings();
      const before = await found(p);
      expect(before.rows).toEqual(expect.arrayContaining(["general", "agents", "access"]));
      expect(before.rows).not.toContain("other");
      await row(p, "agents").click();
      expect(await current(p)).toBe("agents");
      expect(await found(p)).toEqual(before);
      await p.context().close();
    });

    it("keeps them after picking a result under a section", async () => {
      if (skip()) return;
      const p = await settings();
      const before = await found(p);
      await p.locator('a[data-entry="row-agents"]').click();
      expect(await current(p)).toBe("agents");
      expect(await found(p)).toEqual(before);
      await p.context().close();
    });

    it("keeps them after picking another level's section, which redraws the pop-up", async () => {
      if (skip()) return;
      const p = await settings();
      await p.locator('a[data-dn-to][href$="settings=access"]').click();
      await p.locator('a[data-pane="access"][aria-current="true"]').waitFor({ timeout: 5_000 });
      const got = await found(p);
      expect(got.q).toBe("zeb");
      expect(got.rows).toContain("access");
      expect(got.hits).toContain("row-access");
      await p.context().close();
    });

    it("keeps the query after picking a project", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, "/home?settings=general&project=pa");
      await field(p).fill("beta");
      await p.locator('[data-pj="pb"] > button').click();
      await p.waitForFunction(() => new URL(location.href).searchParams.get("project") === "pb", undefined, { timeout: 5_000 });
      await p.locator('[data-pj="pb"] a[data-pane="general"]:not([data-entry])').waitFor({ timeout: 5_000 });
      expect((await found(p)).q).toBe("beta");
      await p.context().close();
    });

    it("keeps them when the page redraws the open pop-up", async () => {
      if (skip()) return;
      const p = await settings();
      const before = await found(p);
      await p.evaluate(async () => {
        const s = (window as unknown as { shell: { reset: () => void; open: (pane: string, o: unknown) => Promise<unknown> } }).shell;
        document.querySelector("dialog[open]")!.setAttribute("data-old", "");
        s.reset();
        await s.open("general", { push: false, ctx: { project: "pa" } });
      });
      await p.locator("dialog[open]:not([data-old])").waitFor({ timeout: 5_000 });
      expect(await found(p)).toEqual(before);
      await p.context().close();
    });

    it("ends the search only when the field is cleared", async () => {
      if (skip()) return;
      const p = await settings();
      await row(p, "agents").click();
      await field(p).fill("");
      const got = await found(p);
      expect(got.rows).toContain("other");
      expect(got.hits).toEqual([]);
      await p.context().close();
    });

    it("still clears, then closes, on Escape after a pick redrew the pop-up", async () => {
      if (skip()) return;
      const p = await settings();
      await p.locator('a[data-dn-to][href$="settings=access"]').click();
      await p.locator('a[data-pane="access"][aria-current="true"]').waitFor({ timeout: 5_000 });
      await field(p).focus();
      await p.keyboard.press("Escape");
      expect(await field(p).inputValue()).toBe("");
      await p.keyboard.press("Escape");
      await p.getByRole("dialog").waitFor({ state: "detached", timeout: 5_000 });
      await p.context().close();
    });

    it("keeps the query on a page that is not a pop-up", async () => {
      if (skip()) return;
      const p = await openPage(browsers[engine]!, "/flat");
      await field(p).fill("zeb");
      await row(p, "two").click();
      expect(await current(p)).toBe("two");
      expect(await found(p)).toEqual({ q: "zeb", rows: ["one", "two"], hits: [] });
      await p.context().close();
    });
  });
