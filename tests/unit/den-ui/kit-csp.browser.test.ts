import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:";
let browser: Browser | null = null;

type KitWin = {
  filed: unknown[];
  DenUI: {
    configure(o: object): void;
    version: { set(label: string): void; unread(on: boolean): void };
    whatsNew: { load(): Promise<unknown>; close(): void };
    update: { set(o: object): void; hide(): void };
    report: { open(): Promise<unknown> };
    busy: {
      run(
        action: string,
        run: (
          h: Record<string, string>,
          progress: (t: string) => void,
        ) => Promise<unknown>,
        opts: object,
      ): Promise<unknown>;
    };
  };
};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["webkit", "firefox"].includes(process.env.DEN_HELPERS_BROWSER ?? "")
        ? process.env.DEN_HELPERS_BROWSER
        : "chromium"
    ) as "chromium" | "webkit" | "firefox";
    browser = await launchBrowser(pw[engine]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
});

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kit</title>
<link rel="stylesheet" href="/kit/tokens.css">
<link rel="stylesheet" href="/kit/base.css">
<link rel="stylesheet" href="/kit/shell.css">
<link rel="stylesheet" href="/kit/whatsnew.css">
<link rel="stylesheet" href="/kit/report.css">
<link rel="stylesheet" href="/kit/update-pill.css">
</head>
<body class="den-has-shell"><div id="shell"></div>
<main id="den-content"><h1>Acme</h1></main>
<script type="module" src="/app.js"></script>
</body></html>`;

const APP = `
import DenUI from "/kit/kit.js";
import { registerActions } from "/kit/busy.js";
import { askConfirm } from "/kit/dialog.js";
window.askConfirm = askConfirm;
registerActions({
  save: { who: "Acme", words: { en: { working: "Saving", success: "Saved", failure: "Could not save" } } },
});
window.filed = [];
DenUI.configure({
  lang: "en",
  product: { name: "Acme" },
  adapter: {
    changelog: async () => [
      { version: "2.0.0", date: "2026-01-02", sections: { Added: [{ text: "Wings" }] } },
      { version: "1.0.0", date: "2026-01-01", sections: { Added: [{ text: "Legs" }] } },
    ],
    fileReport: async (p) => { window.filed.push(p); return { number: 42, url: "https://issues.example.test/42" }; },
  },
  report: { screenshot: false },
});
const model = {
  product: { name: "Acme", version: "2.0.0" },
  groups: [{ id: "work", label: "Work" }],
  nav: [
    { id: "home", label: "Home", href: "/", group: "work", icon: "home", current: true },
    { id: "logs", label: "Logs", href: "/logs", group: "work", icon: "logs", pin: "logs" },
  ],
  slots: {
    start:
      DenUI.scopeHtml({ crumbs: [
        { key: "org", label: "Company", value: "North" },
        { key: "ws", label: "Project", value: "Garden", menu: [{ label: "Garden", href: "#g", current: true }] },
      ] }) + DenUI.searchHtml(),
    bell: DenUI.bellButtonHtml({ count: 1 }),
    account: '<span id="who">me</span>' + DenUI.appearanceButtonHtml(),
  },
  settings: { href: "#settings" },
  account: { name: "Ada Lovelace", login: "ada", href: "#me" },
};
window.searched = 0;
window.shell = DenUI.mount(document.getElementById("shell"), {
  ...model,
  hydrate: {
    onCollapse: (on) => window.shell.setCollapsed(on),
    search: { onActivate: () => window.searched++ },
    bell: { items: [{ text: "Done", href: "#d", time: "now" }] },
    appearance: {
      menu: () => ({ mode: "system", themes: [{ value: "", label: "Default", selected: true }] }),
      onPick: () => {},
    },
  },
});
window.DenUI = DenUI;
window.ready = true;
`;

async function open(width: number): Promise<{ p: Page; bad: string[] }> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  const bad: string[] = [];
  p.on("console", (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text()))
      bad.push(m.text());
  });
  p.on("pageerror", (e) => bad.push(`pageerror: ${e.message}`));
  await p.exposeFunction("cspBad", (s: string) => bad.push(s));
  await p.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { cspBad: (s: string) => void }).cspBad(
        `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`,
      ),
    );
  });
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    const headers = { "Content-Security-Policy": CSP };
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", headers, body: PAGE });
    if (u.pathname === "/h2i.js")
      return r.fulfill({
        contentType: "text/javascript",
        headers,
        body: `window.htmlToImage = { toCanvas: async () => { const c = document.createElement("canvas"); c.width = 40; c.height = 20; const g = c.getContext("2d"); g.fillStyle = "#f00"; g.fillRect(0, 0, 40, 20); return c; } };`,
      });
    if (u.pathname === "/app.js")
      return r.fulfill({ contentType: "text/javascript", headers, body: APP });
    const f = u.pathname.replace(/^\/kit\//, "");
    const file = path.join(SRC, f);
    if (u.pathname.startsWith("/kit/") && fs.existsSync(file))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        headers,
        body: fs.readFileSync(file),
      });
    return r.fulfill({ status: 404, headers, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true);
  return { p, bad };
}

const click = (p: Page, sel: string) => p.locator(sel).click();

function badGets(bad: string[], re: RegExp): Promise<void> {
  return new Promise((done) => {
    const push = bad.push.bind(bad);
    bad.push = (...items: string[]) => {
      const n = push(...items);
      if (items.some((s) => re.test(s))) done();
      return n;
    };
    if (bad.some((s) => re.test(s))) done();
  });
}

describe("a kit page under script-src 'self'; style-src 'self'", () => {
  it("runs the shell, version chip, What's new, update pill and Report with no violation", async () => {
    if (!browser) return;
    const { p, bad } = await open(1280);
    await expect(p.locator(".den-top").isVisible()).resolves.toBe(true);
    expect(
      await p.locator(".den-top").evaluate((e) => getComputedStyle(e).display),
    ).not.toBe("inline");
    await click(p, '[data-act="collapse"]');
    expect(
      await p.evaluate(() =>
        document.body.classList.contains("den-rail-collapsed"),
      ),
    ).toBe(true);
    await p.evaluate(async () => {
      const D = (window as unknown as KitWin).DenUI;
      D.version.set("v2.0.0");
      D.version.unread(true);
      await D.whatsNew.load();
    });
    await click(p, "#version-pill");
    await p.locator("#cl-overlay.open").waitFor();
    await expect(p.locator("#cl-body").innerText()).resolves.toContain("Wings");
    await p.evaluate(() =>
      (window as unknown as KitWin).DenUI.whatsNew.close(),
    );
    await p.evaluate(() =>
      (window as unknown as KitWin).DenUI.update.set({ version: "2.1.0" }),
    );
    await p.locator(".den-upd").waitFor();
    await p.evaluate(() => (window as unknown as KitWin).DenUI.update.hide());
    await click(p, ".den-top [data-den-report]");
    await p.locator("dialog.fb-dlg").waitFor();
    await p.locator('input[data-f="title"]').fill("Flicker");
    await p.locator('textarea[data-f="description"]').fill("It flickers");
    for (const act of ["next", "review", "send"]) {
      const b = p.locator(`dialog.fb-dlg [data-act="${act}"]`);
      await b.waitFor();
      await b.click();
    }
    await expect(p.locator("dialog.fb-dlg").innerText()).resolves.toContain(
      "Filed as #42",
    );
    expect(
      await p
        .locator('dialog.fb-dlg a[href="https://issues.example.test/42"]')
        .count(),
    ).toBeGreaterThan(0);
    expect(
      await p.evaluate(() => (window as unknown as KitWin).filed.length),
    ).toBe(1);
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("without fileReport, Report offers Copy report only", async () => {
    if (!browser) return;
    const { p, bad } = await open(1280);
    await p.evaluate(() =>
      (window as unknown as KitWin).DenUI.configure({
        adapter: {},
        report: { screenshot: false },
      }),
    );
    await p.evaluate(() => (window as unknown as KitWin).DenUI.report.open());
    await p.locator('input[data-f="title"]').fill("Flicker");
    await p.locator('textarea[data-f="description"]').fill("It flickers");
    for (const act of ["next", "review"])
      await click(p, `dialog.fb-dlg [data-act="${act}"]`);
    await p.locator('dialog.fb-dlg [data-act="copy"]').waitFor();
    await expect(
      p.locator('dialog.fb-dlg [data-act="send"]').count(),
    ).resolves.toBe(0);
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("runs the working card (busy.js) with no violation", async () => {
    if (!browser) return;
    const { p, bad } = await open(1280);
    await p.evaluate(() => {
      void (window as unknown as KitWin).DenUI.busy
        .run(
          "save",
          (_h: Record<string, string>, progress: (t: string) => void) => {
            progress("Step one");
            return new Promise((_, no) =>
              setTimeout(() => no({ status: 500 }), 600),
            );
          },
          {},
        )
        .catch(() => {});
    });
    await p.locator("den-busy > [data-bz-card] ol[data-bz-prog]").waitFor();
    await p.locator('den-busy > [data-bz-card] [data-bz="retry"]').waitFor();
    expect(
      await p
        .locator('den-busy > [data-bz-card] [data-bz="retry"]')
        .evaluate((b) => b.getBoundingClientRect().height),
    ).toBeGreaterThanOrEqual(36);
    await p.locator('den-busy > [data-bz-card] [data-bz="details"]').click();
    await p.locator("den-busy > [data-bz-card] pre").waitFor();
    expect(
      await p
        .locator("[data-toasts]")
        .evaluate((s) => getComputedStyle(s).position),
    ).toBe("fixed");
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("runs the scope crumbs, the search, the bell, the account entry, ◐ ▾ and the waiting pill with no violation", async () => {
    if (!browser) return;
    const { p, bad } = await open(1280);
    await click(p, "#den-scope-ws");
    await p.locator("#den-scope-ws-menu").waitFor({ state: "visible" });
    await p.keyboard.press("Escape");
    await click(p, ".den-search");
    await p.keyboard.press("Control+k");
    expect(
      await p.evaluate(
        () => (window as unknown as { searched: number }).searched,
      ),
    ).toBe(2);
    await click(p, ".den-bell");
    await p.locator(".den-bell-pop .den-bell-row").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".den-bell-pop").waitFor({ state: "hidden" });
    await expect(
      p.locator("[data-den-account]").getAttribute("href"),
    ).resolves.toBe("#me");
    await click(p, ".appearance-btn");
    await p.locator("#appearance-btn-menu").waitFor();
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Enter");
    await p.locator("#appearance-btn-menu").waitFor({ state: "detached" });
    await p.evaluate(() =>
      (
        window as unknown as {
          DenUI: { version: { waiting(o: object | null): void } };
        }
      ).DenUI.version.waiting({ label: "stale", action: "Restart" }),
    );
    await p.locator("#stale-pill").waitFor();
    expect(await p.locator("style").count()).toBe(0);
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("runs the ask-and-tell dialog (dialog.js) with no violation", async () => {
    if (!browser) return;
    const { p, bad } = await open(1280);
    await p.evaluate(() => {
      const w = window as unknown as {
        askConfirm: (o: object) => Promise<boolean>;
        answer?: boolean;
      };
      void w.askConfirm({ title: "Sure?", message: "Really." }).then((a) => {
        w.answer = a;
      });
    });
    const ok = p.locator("dialog.dk-dlg .dk-primary");
    await ok.waitFor();
    await p.waitForFunction(() =>
      [...document.styleSheets].some((x) =>
        /\/dialog\.css$/.test(x.href ?? ""),
      ),
    );
    expect(
      await ok.evaluate((b) => b.getBoundingClientRect().height),
    ).toBeGreaterThanOrEqual(36);
    expect(await p.locator("style").count()).toBe(0);
    await ok.click();
    await p.waitForFunction(
      () => (window as unknown as { answer?: boolean }).answer === true,
    );
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("fileReport gets the masked screenshot as a PNG data URL, or null with Don't include", async () => {
    if (!browser) return;
    for (const without of [false, true]) {
      const { p, bad } = await open(1280);
      await p.evaluate(() =>
        (window as unknown as KitWin).DenUI.configure({
          report: { screenshot: true, library: "/h2i.js" },
        }),
      );
      await p.evaluate(() => (window as unknown as KitWin).DenUI.report.open());
      await p.locator('input[data-f="title"]').fill("Flicker");
      await p.locator("canvas[data-shot]").waitFor();
      if (without) await p.locator('input[data-f="noshot"]').check();
      for (const act of ["next", "review", "send"]) {
        const b = p.locator(`dialog.fb-dlg [data-act="${act}"]`);
        await b.waitFor();
        await b.click();
      }
      await p.locator("dialog.fb-dlg", { hasText: "Filed as #42" }).waitFor();
      const shot = await p.evaluate(
        () =>
          (window as unknown as { filed: { shot?: string | null }[] }).filed[0]
            ?.shot,
      );
      if (without) expect(shot).toBeNull();
      else expect(shot).toMatch(/^data:image\/png;base64,/);
      expect(bad).toEqual([]);
      await p.context().close();
    }
  }, 90_000);

  it("opens the ☰ drawer at phone width with no violation", async () => {
    if (!browser) return;
    const { p, bad } = await open(390);
    await click(p, "#den-menu-btn");
    expect(
      await p.evaluate(() => document.body.classList.contains("den-rail-open")),
    ).toBe(true);
    await expect(p.locator(".den-scrim").count()).resolves.toBe(1);
    await p.keyboard.press("Escape");
    expect(
      await p.evaluate(() => document.body.classList.contains("den-rail-open")),
    ).toBe(false);
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("catches a violation (the check is live)", async () => {
    if (!browser) return;
    const { p, bad } = await open(1280);
    const caught = badGets(bad, /style-src/);
    await p.evaluate(() => {
      const s = document.createElement("style");
      s.textContent = "body { color: red }";
      document.head.appendChild(s);
    });
    await caught;
    expect(bad.join("\n")).toMatch(/style-src/);
    await p.context().close();
  }, 60_000);
});
