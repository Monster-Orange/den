import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, BrowserContext, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
const browsers: Record<string, Browser | null> = {
  chromium: null,
  webkit: null,
};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const name of ["chromium", "webkit"] as const) {
      const kind = pw[name];
      browsers[name] = await launchBrowser(kind);
    }
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
}, 90_000);

interface Stub {
  onDisk: string | null;
  restarts: number;
}

async function open(
  name: string,
  o: {
    path?: string;
    width?: number;
    height?: number;
    scale?: number;
    stub?: Stub;
    ctx?: BrowserContext;
  } = {},
): Promise<{ p: Page; ctx: BrowserContext; stub: Stub }> {
  const b = browsers[name]!;
  const ctx =
    o.ctx ??
    (await b.newContext({
      viewport: { width: o.width ?? 1280, height: o.height ?? 800 },
      deviceScaleFactor: o.scale ?? 1,
      colorScheme: "light",
      reducedMotion: "reduce",
    }));
  if (!o.ctx)
    await ctx.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const st = document.createElement("style");
        st.textContent = "#cl-overlay{display:none!important}";
        document.head.appendChild(st);
      });
    });
  const stub = o.stub ?? { onDisk: "9.9.0", restarts: 0 };
  await ctx.route("**/api/server-info", async (route) => {
    const res = await route.fetch();
    const j = (await res.json()) as Record<string, unknown>;
    if (stub.restarts > 0) {
      j.pid = Number(j.pid) + 100_000 * stub.restarts;
      j.startedAt = new Date(Date.now() - 1000).toISOString();
    }
    j.engineStale = stub.onDisk != null;
    j.onDisk = { version: stub.onDisk };
    await route.fulfill({ response: res, json: j });
  });
  await ctx.route("**/api/web/restart", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stub.restarts += 1;
    stub.onDisk = null;
    await route.fulfill({ json: { ok: true } });
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, o.path ?? "/agents");
  await p.waitForFunction(() => "denShell" in window, undefined, {
    timeout: 20_000,
  });
  return { p, ctx, stub };
}

async function closeCtx(ctx: BrowserContext): Promise<void> {
  await ctx.unrouteAll({ behavior: "ignoreErrors" });
  await ctx.close();
}

const PILL = ".den-upd .upd-pill";

async function pillShows(p: Page): Promise<void> {
  await p.waitForSelector(PILL, { state: "visible", timeout: 20_000 });
  await p.waitForFunction(
    (sel) => (document.querySelector(sel)?.textContent ?? "") !== "",
    ".den-upd .upd-sr",
  );
}

async function painted(p: Page): Promise<void> {
  await p.evaluate(
    () =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );
}

async function barPainted(p: Page, colour: string): Promise<void> {
  await p.waitForFunction((c) => {
    const bar = document.querySelector(".den-top")!;
    return (
      getComputedStyle(bar).backgroundColor === c &&
      [...bar.querySelectorAll("*")].every(
        (e) => getComputedStyle(e).visibility === "hidden",
      )
    );
  }, colour);
  await painted(p);
}

type Rect = { left: number; top: number; right: number; bottom: number };
async function rect(p: Page, sel: string): Promise<Rect> {
  return p.evaluate((q) => {
    const r = document.querySelector(q)!.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }, sel);
}

async function pixel(p: Page, x: number, y: number): Promise<number[]> {
  const png = await p.screenshot({
    clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 },
    scale: "css",
  });
  return p.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, 1, 1);
    return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, png.toString("base64"));
}

async function paintBar(p: Page, colour: string): Promise<void> {
  await p.evaluate((c) => {
    const bar = document.querySelector<HTMLElement>(".den-top")!;
    bar.style.setProperty("background", c, "important");
    for (const el of bar.querySelectorAll<HTMLElement>("*"))
      el.style.setProperty("visibility", "hidden", "important");
  }, colour);
}

for (const name of ["chromium", "webkit"]) {
  describe(`update pill (${name})`, () => {
    it("see-through: alpha below 1 and the bar's colour shows through", async () => {
      if (!browsers[name]) return;
      const { p, ctx } = await open(name);
      try {
        await pillShows(p);
        const bg = await p.$eval(
          PILL,
          (el) => getComputedStyle(el).backgroundColor,
        );
        const m =
          /\/\s*([\d.]+)\s*\)$/.exec(bg) ??
          /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(bg);
        expect(m).not.toBeNull();
        expect(Number(m![1])).toBeLessThan(1);
        await paintBar(p, "rgb(0, 160, 0)");
        await p.$$eval(`${PILL} > *`, (els) =>
          els.forEach((e) => ((e as HTMLElement).style.visibility = "hidden")),
        );
        await barPainted(p, "rgb(0, 160, 0)");
        const r = await rect(p, PILL);
        const [red, green, blue] = await pixel(
          p,
          (r.left + r.right) / 2,
          (r.top + r.bottom) / 2,
        );
        expect(green - red).toBeGreaterThan(60);
        expect(green - blue).toBeGreaterThan(60);
        const inside = {
          x: Math.round((r.left + r.right) / 2) - 20,
          y: Math.round((r.top + r.bottom) / 2) - 4,
          width: 40,
          height: 8,
        };
        const greenShot = await p.screenshot({ clip: inside });
        await paintBar(p, "rgb(0, 0, 255)");
        await barPainted(p, "rgb(0, 0, 255)");
        expect(greenShot.equals(await p.screenshot({ clip: inside }))).toBe(
          false,
        );
      } finally {
        await closeCtx(ctx);
      }
    }, 60_000);

    it("no full-width strip: the bar beside the pill is pixel-identical with and without it", async () => {
      if (!browsers[name]) return;
      const { p, ctx } = await open(name);
      try {
        await pillShows(p);
        const r = await rect(p, PILL);
        const bar = await rect(p, ".den-top");
        const vw = await p.evaluate(() => window.innerWidth);
        const clips = [
          { x: 0, y: 0, width: Math.floor(r.left - 48), height: bar.bottom },
          {
            x: Math.ceil(r.right + 48),
            y: 0,
            width: vw - Math.ceil(r.right + 48),
            height: bar.bottom,
          },
        ];
        for (const c of clips) expect(c.width).toBeGreaterThan(100);
        await p.$$eval(".den-top *", (els) =>
          els.forEach((e) =>
            (e as HTMLElement).style.setProperty(
              "visibility",
              "hidden",
              "important",
            ),
          ),
        );
        await p.waitForFunction(() =>
          [...document.querySelectorAll(".den-top *")].every(
            (e) => getComputedStyle(e).visibility === "hidden",
          ),
        );
        await painted(p);
        const shot = () =>
          Promise.all(clips.map((clip) => p.screenshot({ clip })));
        const withPill = await shot();
        await p.$eval(".den-upd", (el) => ((el as HTMLElement).hidden = true));
        await p.locator(PILL).waitFor({ state: "hidden" });
        await painted(p);
        const without = await shot();
        for (let i = 0; i < clips.length; i++)
          expect(withPill[i].equals(without[i])).toBe(true);
        const box = await p.$eval(".den-upd", (el) => {
          const cs = getComputedStyle(el);
          return {
            bg: cs.backgroundColor,
            blur:
              cs.backdropFilter ||
              (cs as unknown as { webkitBackdropFilter?: string })
                .webkitBackdropFilter ||
              "none",
            pe: cs.pointerEvents,
          };
        });
        expect(box.bg).toMatch(/^(rgba\(0, 0, 0, 0\)|transparent)$/);
        expect(box.blur).toBe("none");
        expect(box.pe).toBe("none");
      } finally {
        await closeCtx(ctx);
      }
    }, 60_000);

    for (const zoom of [
      { label: "100%", width: 1280, height: 800, scale: 1 },
      { label: "200%", width: 640, height: 400, scale: 2 },
    ])
      it(`Reload is whole and unclipped at ${zoom.label}`, async () => {
        if (!browsers[name]) return;
        const { p, ctx } = await open(name, zoom);
        try {
          await pillShows(p);
          const go = await rect(p, ".den-upd .upd-go");
          const pill = await rect(p, PILL);
          expect(go.left).toBeGreaterThanOrEqual(0);
          expect(go.right).toBeLessThanOrEqual(zoom.width);
          expect(go.top).toBeGreaterThanOrEqual(pill.top);
          expect(go.bottom).toBeLessThanOrEqual(pill.bottom);
          expect(go.left).toBeGreaterThanOrEqual(pill.left);
          expect(go.right).toBeLessThanOrEqual(pill.right);
          const fit = await p.$eval(".den-upd .upd-go", (el) => ({
            sw: el.scrollWidth,
            cw: el.clientWidth,
            text: (el as HTMLElement).innerText,
            hit:
              document.elementFromPoint(
                el.getBoundingClientRect().left + el.clientWidth / 2,
                el.getBoundingClientRect().top + el.clientHeight / 2,
              ) === el,
          }));
          expect(fit.text).toBe("Reload");
          expect(fit.sw).toBeLessThanOrEqual(fit.cw);
          expect(fit.hit).toBe(true);
        } finally {
          await closeCtx(ctx);
        }
      }, 60_000);

    it("the pill sits within the bar's band, centred on it", async () => {
      if (!browsers[name]) return;
      const { p, ctx } = await open(name);
      try {
        await pillShows(p);
        const pill = await rect(p, PILL);
        const bar = await rect(p, ".den-top");
        expect(pill.top).toBeGreaterThanOrEqual(bar.top - 2);
        expect(pill.bottom).toBeLessThanOrEqual(bar.bottom + 2);
        expect(
          Math.abs((pill.top + pill.bottom) / 2 - (bar.top + bar.bottom) / 2),
        ).toBeLessThanOrEqual(1);
        expect(await p.$('[data-banner="engine"]')).toBeNull();
      } finally {
        await closeCtx(ctx);
      }
    }, 60_000);

    it("unsaved text: Reload asks first, then Cancel goes back", async () => {
      if (!browsers[name]) return;
      const { p, ctx, stub } = await open(name);
      try {
        await pillShows(p);
        await p.evaluate(() => {
          const f = document.createElement("form");
          f.innerHTML = '<textarea id="probe-ta"></textarea>';
          document.getElementById("den-content")!.append(f);
        });
        await p.fill("#probe-ta", "half a thought");
        await p.click(".den-upd .upd-go");
        expect(await p.textContent(".den-upd .upd-msg")).toBe(
          enText("upd.ask"),
        );
        expect(await p.textContent(".den-upd .upd-dismiss")).toBe("Cancel");
        expect(stub.restarts).toBe(0);
        await p.click(".den-upd .upd-dismiss");
        expect(await p.textContent(".den-upd .upd-msg")).toBe(
          enText("upd.msg"),
        );
        expect(
          await p.getAttribute(".den-upd .upd-dismiss", "aria-label"),
        ).toBe("Not now");
        expect(await p.isVisible(PILL)).toBe(true);
        expect(stub.restarts).toBe(0);
        expect(await p.inputValue("#probe-ta")).toBe("half a thought");
      } finally {
        await closeCtx(ctx);
      }
    }, 60_000);

    it("Reload restarts Den's server in place, then reloads the page", async () => {
      if (!browsers[name]) return;
      const { p, ctx, stub } = await open(name);
      try {
        await pillShows(p);
        await p.evaluate(() => {
          (window as unknown as { __before: number }).__before = 1;
        });
        await p.click(".den-upd .upd-go");
        await p.waitForFunction(
          () => !(window as unknown as { __before?: number }).__before,
          undefined,
          { timeout: 30_000 },
        );
        expect(stub.restarts).toBe(1);
        await p.waitForFunction(() => "denShell" in window);
        await p.waitForTimeout(1500);
        expect(await p.$(PILL)).toBeNull();
      } finally {
        await closeCtx(ctx);
      }
    }, 60_000);

    it.skip("Not now hides it, and it stays hidden for that version", async () => {
      if (!browsers[name]) return;
      const { p, ctx, stub } = await open(name);
      try {
        await pillShows(p);
        await p.click(".den-upd .upd-dismiss");
        expect(await p.$(PILL)).toBeNull();
        await p.goto(`${s!.base}/services`);
        await p.waitForFunction(() => "denShell" in window);
        await p.waitForTimeout(2000);
        expect(await p.$(PILL)).toBeNull();
        stub.onDisk = "9.9.1";
        await p.reload();
        await pillShows(p);
      } finally {
        await closeCtx(ctx);
      }
    }, 60_000);

    for (const [lang, words] of [
      [
        "es",
        {
          msg: "Hay una nueva versión de Den.",
          go: "Recargar",
          dismiss: "Ahora no",
          ask: "Tienes texto sin guardar en esta página. ¿Recargar igualmente?",
          cancel: "Cancelar",
        },
      ],
      [
        "ja",
        {
          msg: "Den の新しいバージョンがあります。",
          go: "再読み込み",
          dismiss: "後で",
          ask: "このページに保存していないテキストがあります。それでも再読み込みしますか?",
          cancel: "キャンセル",
        },
      ],
    ] as const)
      it(`${lang} words`, async () => {
        if (!browsers[name]) return;
        await s!.settings({ language: lang });
        const { p, ctx } = await open(name);
        try {
          await pillShows(p);
          expect(await p.textContent(".den-upd .upd-msg")).toBe(words.msg);
          expect(await p.textContent(".den-upd .upd-go")).toBe(words.go);
          expect(
            await p.getAttribute(".den-upd .upd-dismiss", "aria-label"),
          ).toBe(words.dismiss);
          await p.evaluate(() => {
            const f = document.createElement("form");
            f.innerHTML = '<input type="text" id="probe-in">';
            document.getElementById("den-content")!.append(f);
          });
          await p.fill("#probe-in", "x");
          await p.click(".den-upd .upd-go");
          expect(await p.textContent(".den-upd .upd-msg")).toBe(words.ask);
          expect(await p.textContent(".den-upd .upd-dismiss")).toBe(
            words.cancel,
          );
        } finally {
          await closeCtx(ctx);
          await s!.settings({ language: "en" });
        }
      }, 60_000);
  });
}
