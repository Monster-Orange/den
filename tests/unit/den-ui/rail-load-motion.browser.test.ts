import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { shellHtml } from "../../../packages/den-ui/src/shell-html.js";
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

const STYLES = ["tokens", "fonts", "base", "shell", "report", "dialog"];

const MODEL = {
  lang: "en",
  product: {
    name: "Acme",
    version: "1.0.0",
    mark: { text: "A", label: "Acme" },
  },
  groups: [{ id: "work", label: "Work" }],
  nav: [
    {
      id: "home",
      label: "Home",
      href: "/",
      group: "work",
      icon: "home",
      current: true,
    },
    { id: "runs", label: "Runs", href: "/runs", group: "work", icon: "home" },
  ],
};

const page = (server: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${STYLES.map((s) => `<link rel="stylesheet" href="/kit/${s}.css">`).join("\n")}
<style>body { margin: 0; }</style>
</head>
<body class="den-has-shell"><div class="den-shell" id="den-shell">${server ? shellHtml(MODEL) : ""}</div>
<main id="den-content"><p>Some words on the page.</p></main>
<script type="module" src="/app.js?${server ? "hydrate" : "mount"}"></script>
</body></html>`;

const APP = `
import DenUI from "/kit/kit.js";
const model = ${JSON.stringify(MODEL)};
DenUI.configure({ lang: "en", product: { name: "Acme" } });
const root = document.getElementById("den-shell");
if (new URL(import.meta.url).search === "?hydrate") DenUI.hydrate(root, {});
else DenUI.mount(root, model);
window.ready = true;
`;

function sampleFrames() {
  const w = window as unknown as {
    railX: Array<[number, number] | null>;
    sampling: boolean;
  };
  w.railX = [];
  w.sampling = true;
  const t0 = performance.now();
  const tick = () => {
    const r = document.getElementById("den-rail");
    if (r) {
      const b = r.getBoundingClientRect();
      w.railX.push([Math.round(b.x), Math.round(b.width)]);
    } else w.railX.push(null);
    if (w.sampling && performance.now() - t0 < 1500)
      requestAnimationFrame(tick);
    else w.sampling = false;
  };
  requestAnimationFrame(tick);
}

async function open(
  b: Browser,
  server: boolean,
  reducedMotion: "reduce" | "no-preference" = "no-preference",
  o: { phone?: boolean; landscape?: boolean } = {},
): Promise<Page> {
  const ctx = await b.newContext({
    viewport: o.landscape
      ? { width: 844, height: 390 }
      : { width: 390, height: 844 },
    reducedMotion,
    ...(o.phone
      ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 }
      : {}),
  });
  await ctx.addInitScript(sampleFrames);
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: page(server) });
    if (u.pathname === "/app.js")
      return r.fulfill({ contentType: "text/javascript", body: APP });
    const f = u.pathname.replace(/^\/kit\//, "");
    const file = path.join(SRC, f);
    if (u.pathname.startsWith("/kit/") && fs.existsSync(file))
      return r.fulfill({
        contentType: f.endsWith(".css")
          ? "text/css"
          : f.endsWith(".woff2")
            ? "font/woff2"
            : "text/javascript",
        body: fs.readFileSync(file),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true);
  return p;
}

async function loadSamples(p: Page) {
  await p.waitForFunction(
    () => {
      const w = window as unknown as { railX: unknown[]; sampling: boolean };
      return w.railX.length > 0 && !w.sampling;
    },
    undefined,
    { timeout: 10_000 },
  );
  return p.evaluate(
    () =>
      (window as unknown as { railX: Array<[number, number] | null> }).railX,
  );
}

async function xsDuring(p: Page, act: () => Promise<void>) {
  await p.evaluate(() => {
    const w = window as unknown as { xs: number[]; on: boolean };
    w.xs = [];
    w.on = true;
    const tick = () => {
      const r = document.getElementById("den-rail")!;
      w.xs.push(Math.round(r.getBoundingClientRect().x));
      if (w.on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  const after = await p.evaluate(
    () => (window as unknown as { xs: number[] }).xs.length,
  );
  await p.waitForFunction(
    (after) => {
      const w = window as unknown as { xs: number[] };
      const tail = w.xs.slice(after);
      const r = document.getElementById("den-rail")!;
      return (
        tail.length >= 3 &&
        r.getAnimations().length === 0 &&
        tail.slice(-3).every((x) => x === tail[tail.length - 1])
      );
    },
    after,
    { polling: "raf", timeout: 10_000 },
  );
  return p.evaluate(() => {
    const w = window as unknown as { xs: number[]; on: boolean };
    w.on = false;
    return w.xs;
  });
}

const offScreen = (s: [number, number] | null) =>
  s === null || s[0] + s[1] <= 0;

for (const engine of ["chromium", "webkit"]) {
  describe(`den-ui 0.7.2 the phone rail never slides on load (${engine})`, () => {
    for (const [server, o, label] of [
      [true, {}, "a shell in the page's HTML"],
      [false, {}, "a shell the kit mounts"],
      [true, { phone: true }, "a phone, a shell in the page's HTML"],
    ] as const) {
      it(`${label}: the rail is off-screen from the first frame, no in-between x`, async () => {
        const b = browsers[engine];
        if (!b) return;
        const p = await open(b, server, "no-preference", o);
        const xs = await loadSamples(p);
        const seen = xs.filter((s) => s !== null);
        expect(seen.length).toBeGreaterThan(0);
        expect(xs.filter((s) => !offScreen(s))).toEqual([]);
        expect(new Set(seen.map((s) => s![0])).size).toBe(1);
        await p.context().close();
      });
    }

    it("the window narrows past 720 before anyone touched ☰: the rail goes straight to shut", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, true, "no-preference", { landscape: true });
      await loadSamples(p);
      const xs = await xsDuring(p, () =>
        p.setViewportSize({ width: 390, height: 844 }),
      );
      const w = await p.evaluate(() =>
        Math.round(
          document.getElementById("den-rail")!.getBoundingClientRect().width,
        ),
      );
      const shut = xs[xs.length - 1];
      expect(shut + w).toBeLessThanOrEqual(0);
      expect(xs.filter((x) => x !== 0 && x !== shut)).toEqual([]);
      await p.context().close();
    });

    it("opening and closing the drawer each run the slide to its end, on a busy page too", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, true);
      await loadSamples(p);
      const rail = await p.evaluate(() => {
        const b = document.getElementById("den-rail")!.getBoundingClientRect();
        return { x: Math.round(b.x), w: Math.round(b.width) };
      });
      expect(rail.x + rail.w).toBeLessThanOrEqual(0);
      await p.evaluate(() => {
        const r = document.getElementById("den-rail")!;
        const w = window as unknown as { tx: string[] };
        w.tx = [];
        for (const t of ["transitionrun", "transitionend", "transitioncancel"])
          r.addEventListener(t, (e) => {
            if ((e as TransitionEvent).propertyName === "transform")
              w.tx.push(t);
          });
        const busy = () => {
          void getComputedStyle(r).transform;
          const t0 = performance.now();
          while (performance.now() - t0 < 400) {
            /* empty */
          }
        };
        window.addEventListener("click", busy);
        window.addEventListener("keydown", busy);
      });
      const tx = () =>
        p.evaluate(() => (window as unknown as { tx: string[] }).tx);
      const railX = () =>
        p.evaluate(() =>
          Math.round(
            document.getElementById("den-rail")!.getBoundingClientRect().x,
          ),
        );
      const settled = (n: number) =>
        p.waitForFunction(
          (n) =>
            (window as unknown as { tx: string[] }).tx.length >= n &&
            document.getElementById("den-rail")!.getAnimations().length === 0,
          n,
          { timeout: 10_000 },
        );

      await p.locator("#den-menu-btn").click();
      await settled(2);
      expect(await tx()).toEqual(["transitionrun", "transitionend"]);
      expect(await p.evaluate(() => document.body.className)).toContain(
        "den-rail-open",
      );
      expect(await railX()).toBe(0);

      await p.keyboard.press("Escape");
      await settled(4);
      expect(await tx()).toEqual([
        "transitionrun",
        "transitionend",
        "transitionrun",
        "transitionend",
      ]);
      expect(await railX()).toBe(rail.x);
      expect(
        await p.evaluate(
          () =>
            getComputedStyle(document.getElementById("den-rail")!)
              .transitionDuration,
        ),
      ).not.toBe("0s");
      await p.context().close();
    });

    it("mid-slide, the drawer is between shut and open both ways (the slide held at 90 ms)", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, true);
      await loadSamples(p);
      const shut = await p.evaluate(() =>
        Math.round(
          document.getElementById("den-rail")!.getBoundingClientRect().x,
        ),
      );
      const midway = (start: string) =>
        p.evaluate((start) => {
          if (start === "open")
            (document.getElementById("den-menu-btn") as HTMLElement).click();
          else
            document.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
            );
          const r = document.getElementById("den-rail")!;
          void getComputedStyle(r).transform;
          const a = r
            .getAnimations()
            .find(
              (x) =>
                (x as unknown as { transitionProperty?: string })
                  .transitionProperty === "transform",
            );
          if (!a) return { found: false, x: NaN, end: NaN };
          a.pause();
          a.currentTime = 90;
          const x = Math.round(r.getBoundingClientRect().x);
          a.finish();
          return {
            found: true,
            x,
            end: Math.round(r.getBoundingClientRect().x),
          };
        }, start);

      const opening = await midway("open");
      expect(opening.found).toBe(true);
      expect(opening.x).toBeGreaterThan(shut + 1);
      expect(opening.x).toBeLessThan(-1);
      expect(opening.end).toBe(0);

      const closing = await midway("close");
      expect(closing.found).toBe(true);
      expect(closing.x).toBeGreaterThan(shut + 1);
      expect(closing.x).toBeLessThan(-1);
      expect(closing.end).toBe(shut);
      await p.context().close();
    });

    it("with reduced motion, opening and closing don't animate", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, true, "reduce");
      await loadSamples(p);
      const shut = await p.evaluate(() =>
        Math.round(
          document.getElementById("den-rail")!.getBoundingClientRect().x,
        ),
      );
      const opening = await xsDuring(p, () =>
        p.locator("#den-menu-btn").click(),
      );
      expect(opening.filter((x) => x !== shut && x !== 0)).toEqual([]);
      expect(
        await p.evaluate(
          () =>
            getComputedStyle(document.getElementById("den-rail")!)
              .transitionDuration,
        ),
      ).toBe("0s");
      const closing = await xsDuring(p, () => p.keyboard.press("Escape"));
      expect(closing.filter((x) => x !== shut && x !== 0)).toEqual([]);
      await p.context().close();
    });
  });
}
