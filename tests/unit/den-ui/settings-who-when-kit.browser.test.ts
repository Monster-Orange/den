import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const SHOTS = process.env.DEN_SHOTS;

const last = { by: "@sam", at: "2026-11-18T10:40:00.000Z" };
const who = ["Owners", "Admins"];

const rows = (readOnly: boolean) => {
  const data = { who, last, readOnly };
  return [
    {
      kind: "toggle",
      id: "own",
      label: "Doc owners can download",
      help: "Owners of a doc, mock or image can download it from More.",
      checked: true,
      instant: true,
      ...data,
    },
    {
      kind: "toggle",
      id: "row",
      label: "Weekly summary",
      help: "Sent on Mondays.",
      ...data,
    },
    {
      kind: "form",
      id: "lim",
      label: "Limits",
      action: "/s",
      ...data,
      rows: [
        { kind: "text", type: "number", id: "per", label: "Per page", value: "50" },
        { kind: "text", type: "number", id: "ttl", label: "Handover", value: "10", unit: "min" },
      ],
    },
    {
      kind: "form",
      id: "mdl",
      label: "AI",
      action: "/s",
      who,
      last: null,
      readOnly,
      cancel: {},
      aside: { label: "Remove" },
      rows: [{ kind: "text", id: "model", label: "Model", value: "Small" }],
    },
    {
      kind: "text",
      id: "tz",
      label: "Time zone",
      value: "UTC",
      form: { action: "/s" },
      ...data,
    },
    { kind: "text", id: "name", label: "Name", value: "default", ...data },
  ];
};

const spec = (readOnly: boolean) => ({
  kind: "settings",
  title: "Settings",
  base: "/",
  closeHref: "/",
  current: "p",
  panes: [{ id: "p", title: "Limits", rows: rows(readOnly) }],
});

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
const ro = new URL(location.href).searchParams.get("ro") === "1";
window.shell = mountSettingsShell({ kind: "settings", src: async () => (await fetch("/spec/" + (ro ? 1 : 0))).json() });
window.shell.open("p");
</script></body></html>`;

async function openPage(browser: Browser, width: number, ro: boolean): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width, height: 1400 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/spec/"))
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify(spec(u.pathname.endsWith("1"))),
      });
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home?settings=p&ro=${ro ? 1 : 0}`);
  await p.locator('dialog[open] [data-entry="lim"]').waitFor();
  return p;
}

async function boxes(p: Page, entry: string) {
  const row = p.locator(`[data-entry="${entry}"]`);
  const line = (await row.locator(`[id="${entry}-meta"]`).boundingBox())!;
  const save = (await row.locator('button[type="submit"]').boundingBox())!;
  return { line, save };
}

let browser: Browser | null = null;

beforeAll(async () => {
  try {
    browser = await launchBrowser("chromium");
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: browser ? [browser] : [] });
}, 60_000);

describe("who and when, drawn (issue 2349)", () => {
  it.each(["lim", "mdl", "tz"])(
    "1280: the %s line sits left of Save, on its line",
    async (entry) => {
      if (!browser) return;
      const p = await openPage(browser, 1280, false);
      const { line, save } = await boxes(p, entry);
      expect(line.x + line.width).toBeLessThanOrEqual(save.x);
      const mid = line.y + line.height / 2;
      expect(mid).toBeGreaterThan(save.y);
      expect(mid).toBeLessThan(save.y + save.height);
      await p.context().close();
    },
    60_000,
  );

  it.each(["lim", "mdl", "tz"])(
    "390: the %s line wraps above Save, inside the screen",
    async (entry) => {
      if (!browser) return;
      const p = await openPage(browser, 390, false);
      const { line, save } = await boxes(p, entry);
      expect(line.y + line.height).toBeLessThanOrEqual(save.y);
      expect(line.x).toBeGreaterThanOrEqual(0);
      expect(line.x + line.width).toBeLessThanOrEqual(390);
      await p.context().close();
    },
    60_000,
  );

  it("390: Cancel and Save stay side by side beside a form's other action", async () => {
    if (!browser) return;
    const p = await openPage(browser, 390, false);
    const form = p.locator('[data-entry="mdl"]');
    const cancel = (await form.locator('[data-dn-action="cancel"]').boundingBox())!;
    const save = (await form.locator('button[type="submit"]').boundingBox())!;
    expect(save.y).toBe(cancel.y);
    await p.context().close();
  }, 60_000);

  it("a disabled field is drawn greyed out", async () => {
    if (!browser) return;
    const p = await openPage(browser, 1280, true);
    for (const id of ["per-i", "name-in"])
      expect(
        Number(await p.evaluate(`getComputedStyle(document.getElementById("${id}")).opacity`)),
      ).toBeLessThan(1);
    await p.context().close();
  }, 60_000);

  it.each([390, 1280])(
    "%i: someone who can't change it gets disabled controls and no Save",
    async (width) => {
      if (!browser) return;
      for (const ro of [false, true]) {
        const p = await openPage(browser, width, ro);
        const dlg = p.locator("dialog[open]");
        const open = dlg.locator("[data-entry] :is(input, select, textarea):enabled:not([type=hidden], [readonly])");
        expect((await open.count()) === 0).toBe(ro);
        expect((await dlg.locator('[data-entry] button[type="submit"]').count()) === 0).toBe(ro);
        expect(await dlg.locator('p[id$="-meta"], span[id$="-meta"]').count()).toBe(6);
        const overflow = await p.evaluate(
          "document.querySelector('dialog[open] .dn-body, dialog[open]').scrollWidth - document.querySelector('dialog[open] .dn-body, dialog[open]').clientWidth",
        );
        expect(overflow).toBeLessThanOrEqual(0);
        if (SHOTS)
          await p.screenshot({
            path: path.join(SHOTS, `${width}-${ro ? "member" : "owner"}.png`),
          });
        await p.context().close();
      }
    },
    90_000,
  );
});
