import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { DIALOG_NAV_WORDS } from "../../../packages/den-ui/src/dialog-nav.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const RO = "RO-LINE";
const FIELD = "Display name";
const DESC = "DESC-LINE";
const browsers: Record<string, Browser | null> = {};
const launchErr: Record<string, unknown> = {};
const browserFor = (engine: string): Browser | null => {
  if (launchErr[engine]) throw launchErr[engine];
  return browsers[engine] ?? null;
};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const [name, kind] of [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ] as const)
      browsers[name] = await launchBrowser(kind).catch((err: unknown) => {
        if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") launchErr[name] = err;
        return null;
      });
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers) });
}, 60_000);

const GENERAL =
  `<form action="/save" method="post"><div data-entry="name">` +
  `<label for="f-name">${FIELD}</label><input id="f-name" name="name" value="Ada" data-dn-typed></div>` +
  `<button id="save">Save</button></form>` +
  `<p><a id="to-locked" href="?settings=locked&at=owner" data-dn-to="locked" data-dn-at="owner">Company</a></p>`;
const KEYS = `<div data-entry="token" data-entry-keys="bearer secret"><label for="f-token">Access token</label><input id="f-token"></div>`;
const LOCKED = `<div data-entry="owner"><label for="f-owner">Owner</label><input id="f-owner" value="mo"></div>`;

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/button.css">
<link rel="stylesheet" href="/dialog.css">
<link rel="stylesheet" href="/dialog-nav.css"></head>
<body><button id="opener">Open</button><div id="host"></div>
<script type="module">
import { dialogNavHtml, hydrateDialogNav } from "/dialog-nav.js";
document.getElementById("host").innerHTML = dialogNavHtml({
  id: "kit-dn",
  title: "Settings",
  href: location.pathname + location.search,
  shown: false,
  groups: [{ label: "Yours", panes: [
    { id: "general", title: "General", desc: ${JSON.stringify(DESC)}, html: ${JSON.stringify(GENERAL)} },
    { id: "keys", title: "Keys", html: ${JSON.stringify(KEYS)} },
    { id: "locked", title: "Company", readOnly: ${JSON.stringify(RO)}, html: ${JSON.stringify(LOCKED)} },
  ] }],
});
window.dn = hydrateDialogNav(document.getElementById("kit-dn"));
document.getElementById("opener").addEventListener("click", (e) =>
  window.dn.open(null, null, e.currentTarget),
);
window.ready = true;
</script></body></html>`;

interface Kit {
  p: Page;
  saves: { pane: string | null }[];
}

async function load(b: Browser, phone = false): Promise<Kit> {
  const ctx = await b.newContext({
    reducedMotion: "reduce",
    viewport: phone
      ? { width: 390, height: 844 }
      : { width: 1280, height: 900 },
  });
  const p = await ctx.newPage();
  const saves: Kit["saves"] = [];
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE });
    if (u.pathname === "/save") {
      saves.push({ pane: r.request().headers()["x-dn-pane"] ?? null });
      return r.fulfill({
        contentType: "text/html",
        headers: { "x-dn-pane": "1" },
        body: "<p data-saved></p>",
      });
    }
    const file = path.join(SRC, u.pathname.slice(1));
    if (/^\/[\w-]+\.(js|css)$/.test(u.pathname) && fs.existsSync(file))
      return r.fulfill({
        contentType: u.pathname.endsWith(".css")
          ? "text/css"
          : "text/javascript",
        body: fs.readFileSync(file, "utf-8"),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(
    () => (window as unknown as { ready?: boolean }).ready,
  );
  return { p, saves };
}

const openAt = (p: Page, pane: string | null) =>
  p.evaluate((pane) => {
    const w = window as unknown as {
      dn: { open(p: string | null, at: null, from: Element | null): void };
    };
    w.dn.open(pane, null, document.getElementById("opener"));
  }, pane);
const query = (p: Page) =>
  p.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
const isOpen = (p: Page) =>
  p.$eval("#kit-dn", (d) => (d as HTMLDialogElement).open);
const shown = (p: Page, pane: string) =>
  p.locator(`#kit-dn section[data-dn-pane="${pane}"]`).isVisible();
const activeId = (p: Page) =>
  p.evaluate(() => document.activeElement?.id ?? "");
const closed = (p: Page) =>
  p.waitForFunction(
    () => !(document.getElementById("kit-dn") as HTMLDialogElement).open,
    undefined,
    { timeout: 5_000 },
  );
const addressClean = (p: Page) =>
  p.waitForFunction(() => location.search === "", undefined, {
    timeout: 5_000,
  });

for (const engine of ["chromium", "webkit"]) {
  describe(`den-ui dialog-nav (${engine})`, () => {
    it("search jumps to a matching row", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "general");
      await p.fill("#kit-dn [data-dn-search]", "token");
      await p.waitForSelector('[data-dn-hit="keys"][data-dn-at="token"]');
      await p.keyboard.press("Enter");
      await p.waitForFunction(
        () => document.activeElement?.id === "f-token",
        undefined,
        { timeout: 5_000 },
      );
      expect(await shown(p, "keys")).toBe(true);
      expect(await shown(p, "general")).toBe(false);
      expect(await query(p)).toEqual({ settings: "keys", at: "token" });
      expect(await p.inputValue("#kit-dn [data-dn-search]")).toBe("");
      await p.context().close();
    }, 60_000);

    it("search matches a row by its keywords", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "general");
      await p.fill("#kit-dn [data-dn-search]", "bearer");
      await p.waitForSelector('[data-dn-hit="keys"][data-dn-at="token"]', {
        timeout: 5_000,
      });
      await p.context().close();
    }, 60_000);

    it("the open pane is in the address, and Back closes the dialog", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      const before = await p.evaluate(() => history.length);
      await openAt(p, "general");
      expect(await query(p)).toEqual({ settings: "general" });
      await p.click('#kit-dn a[data-dn-pane="keys"]');
      expect(await query(p)).toEqual({ settings: "keys" });
      expect(await p.evaluate(() => history.length)).toBe(before + 1);
      await p.evaluate(() => history.back());
      await closed(p);
      await addressClean(p);
      expect(await isOpen(p)).toBe(false);
      await p.context().close();
    }, 60_000);

    it("leaving with an unsaved change asks first, and keeps it on No", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "general");
      await p.fill("#f-name", "Grace");
      const x = "#kit-dn > header > [data-dn-close]";
      await p.click(x);
      await p.waitForSelector('[data-dk="cancel"]', { timeout: 5_000 });
      expect(await p.locator('[role="alertdialog"]').textContent()).toContain(
        DIALOG_NAV_WORDS.en!.discard.replace("{field}", FIELD),
      );
      await p.click('[data-dk="cancel"]');
      await p.waitForSelector('[data-dk="cancel"]', { state: "detached" });
      expect(await isOpen(p)).toBe(true);
      expect(await p.inputValue("#f-name")).toBe("Grace");
      await p.click(x);
      await p.click('[data-dk="ok"]', { timeout: 5_000 });
      await closed(p);
      expect(await p.inputValue("#f-name")).toBe("Ada");
      await p.context().close();
    }, 60_000);

    it("a read-only pane shows its line and its controls can't be changed", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "locked");
      expect(await shown(p, "locked")).toBe(true);
      expect(await p.locator("#f-owner").isEditable()).toBe(false);
      expect(await p.locator("#f-name").isEditable()).toBe(true);
      expect(
        await p.$eval(
          "#kit-dn section[data-dn-pane='locked'] fieldset",
          (f) => f.previousElementSibling?.textContent ?? "",
        ),
      ).toBe(RO);
      await p.context().close();
    }, 60_000);

    it("a form in a pane saves in place", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p, saves } = await load(b);
      await openAt(p, "general");
      await p.evaluate(() => {
        (window as unknown as { mark: number }).mark = 1;
      });
      await p.click("#save");
      const say = '#kit-dn section[data-dn-pane="general"] > p[role="status"]';
      await p.waitForSelector(say, { timeout: 5_000 });
      expect(await p.textContent(say)).toBe(DIALOG_NAV_WORDS.en!.saved);
      expect(
        await p
          .locator('#kit-dn section[data-dn-pane="general"] [data-saved]')
          .count(),
      ).toBe(1);
      expect(saves).toEqual([{ pane: "1" }]);
      expect(
        await p.evaluate(() => (window as unknown as { mark?: number }).mark),
      ).toBe(1);
      expect(await isOpen(p)).toBe(true);
      expect(await query(p)).toEqual({ settings: "general" });
      await p.context().close();
    }, 60_000);

    it("Close is a ✕ icon, a ghost button named by the close word, within the 56px header", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "general");
      const head = p.locator("#kit-dn > header");
      const x = p.locator("#kit-dn > header > [data-dn-close]");
      expect(await x.textContent()).toBe("✕");
      expect(await x.getAttribute("aria-label")).toBe(
        DIALOG_NAV_WORDS.en!.close,
      );
      const hb = (await head.boundingBox())!;
      const xb = (await x.boundingBox())!;
      expect(Math.round(hb.height)).toBe(56);
      expect([xb.y >= hb.y, xb.y + xb.height <= hb.y + hb.height]).toEqual([
        true,
        true,
      ]);
      expect(
        await x.evaluate((el) => getComputedStyle(el).backgroundColor),
      ).toBe("rgba(0, 0, 0, 0)");
      await p.context().close();
    }, 60_000);

    it("the open row: a 3px --accent bar on its inner start edge, mirrored right to left", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "general");
      const bar = () =>
        p.evaluate(() => {
          const row = document.querySelector(
            '#kit-dn a[data-dn-pane][aria-current="true"]',
          )!;
          const probe = document.createElement("i");
          probe.style.color = "var(--accent)";
          row.append(probe);
          const accent = getComputedStyle(probe).color;
          probe.remove();
          const cs = getComputedStyle(row);
          return {
            shadow: cs.boxShadow,
            accent,
            weight: cs.fontWeight,
            height: row.getBoundingClientRect().height,
          };
        });
      const ltr = await bar();
      expect(ltr.shadow).toBe(`${ltr.accent} 3px 0px 0px 0px inset`);
      expect([ltr.weight, Math.round(ltr.height)]).toEqual(["500", 36]);
      await p.evaluate(() =>
        document.getElementById("kit-dn")!.setAttribute("dir", "rtl"),
      );
      const rtl = await bar();
      expect(rtl.shadow).toBe(`${rtl.accent} -3px 0px 0px 0px inset`);
      await p.context().close();
    }, 60_000);

    it("a pane's description shows under its title in --muted", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "general");
      const got = await p.evaluate(() => {
        const sec = document.querySelector(
          '#kit-dn section[data-dn-pane="general"]',
        )!;
        const h = sec.querySelector("h3")!;
        const d = h.parentElement!.querySelector("p")!;
        const probe = document.createElement("i");
        probe.style.color = "var(--muted)";
        sec.append(probe);
        const muted = getComputedStyle(probe).color;
        probe.remove();
        const hb = h.getBoundingClientRect();
        const db = d.getBoundingClientRect();
        return {
          text: d.textContent,
          color: getComputedStyle(d).color,
          muted,
          below: db.top >= hb.bottom - 0.5,
          start: Math.abs(db.left - hb.left) < 0.5,
          shown: db.height > 0,
        };
      });
      expect(got).toEqual({
        text: DESC,
        color: got.muted,
        muted: got.muted,
        below: true,
        start: true,
        shown: true,
      });
      await p.context().close();
    }, 60_000);

    it("at 390px: the list, then the pane with a 44px ← and ✕, and ← back to the list", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b, true);
      await openAt(p, null);
      const dlg = p.locator("#kit-dn");
      expect(await dlg.getAttribute("data-dn-screen")).toBe("list");
      const row = p.locator('#kit-dn a[data-dn-pane="general"]');
      expect(await row.isVisible()).toBe(true);
      expect(await shown(p, "general")).toBe(false);
      await row.click();
      expect(await dlg.getAttribute("data-dn-screen")).toBe("pane");
      expect(await shown(p, "general")).toBe(true);
      expect(await row.isVisible()).toBe(false);
      for (const sel of ["[data-dn-back]", "[data-dn-close]"]) {
        const box = await p
          .locator(`#kit-dn section[data-dn-pane="general"] ${sel}`)
          .boundingBox();
        expect([sel, box!.width >= 44, box!.height >= 44]).toEqual([
          sel,
          true,
          true,
        ]);
      }
      expect(
        await p
          .locator('#kit-dn section[data-dn-pane="general"] [data-dn-close]')
          .getAttribute("aria-label"),
      ).toBe(DIALOG_NAV_WORDS.en!.close);
      await p.click('#kit-dn section[data-dn-pane="general"] [data-dn-back]');
      await p.waitForSelector('#kit-dn[data-dn-screen="list"]', {
        timeout: 5_000,
      });
      expect(await row.isVisible()).toBe(true);
      await p.context().close();
    }, 60_000);

    it("at 390px: ✕ unwinds the whole history it added", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b, true);
      await openAt(p, null);
      await p.click('#kit-dn a[data-dn-pane="general"]');
      expect(await query(p)).toEqual({ settings: "general" });
      await p.click('#kit-dn section[data-dn-pane="general"] [data-dn-close]');
      await closed(p);
      await addressClean(p);
      expect(await p.evaluate(() => history.state)).toBeNull();
      await p.context().close();
    }, 60_000);

    it("a data-dn-to link switches panes in place", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await openAt(p, "general");
      await p.evaluate(() => {
        (window as unknown as { mark: number }).mark = 1;
      });
      await p.click("#to-locked");
      await p.waitForFunction(
        () => document.activeElement?.getAttribute("data-dn-pane") === "locked",
        undefined,
        { timeout: 5_000 },
      );
      expect(await shown(p, "locked")).toBe(true);
      expect(await shown(p, "general")).toBe(false);
      expect(await query(p)).toEqual({ settings: "locked", at: "owner" });
      expect(
        await p.evaluate(() => (window as unknown as { mark?: number }).mark),
      ).toBe(1);
      await p.context().close();
    }, 60_000);

    it("Esc closes it, takes its entry off the address and gives focus back", async () => {
      const b = browserFor(engine);
      if (!b) return;
      const { p } = await load(b);
      await p.click("#opener");
      await p.waitForSelector("#kit-dn[open]");
      expect(await query(p)).toEqual({ settings: "general" });
      await p.keyboard.press("Escape");
      await closed(p);
      await addressClean(p);
      expect(await activeId(p)).toBe("opener");
      await p.context().close();
    }, 60_000);
  });
}
