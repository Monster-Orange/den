import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, BrowserContext, Page, Route } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
const browsers: Record<string, Browser> = {};
let devices: Record<string, Record<string, unknown>> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    devices = pw.devices as unknown as typeof devices;
    for (const [name, kind] of [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ] as const)
      browsers[name] = await launchBrowser(kind);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
}, 60_000);

const IPAD_DEFAULT = () => {
  const put = () => {
    const st = document.createElement("style");
    st.textContent = "@layer ipad-default { dialog { height: auto; } }";
    document.head.prepend(st);
  };
  if (document.head) put();
  else document.addEventListener("DOMContentLoaded", put, { once: true });
};

function rewrite(text: string, noDvh: boolean): string {
  let t = text.replace(/(^|[^-\w])height:\s*fit-content\s*;?/g, "$1");
  if (noDvh) t = t.replace(/(\d)dvh\b/g, "$1xdvh");
  return t;
}

async function model(ctx: BrowserContext, noDvh: boolean): Promise<void> {
  await ctx.addInitScript(IPAD_DEFAULT);
  await ctx.route("**/*", async (route: Route) => {
    const req = route.request();
    if (req.url().includes("/kit/report-shot.js"))
      return route.fulfill({ status: 404 });
    if (!["document", "stylesheet", "script"].includes(req.resourceType()))
      return route.continue();
    const res = await route.fetch({ maxRetries: 1 });
    await route.fulfill({
      response: res,
      body: rewrite(await res.text(), noDvh),
    });
  });
}

async function agentsPage(ctx: BrowserContext): Promise<Page> {
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForFunction(() => "denShell" in window, undefined, {
    timeout: 20_000,
  });
  await p.waitForSelector("#ag-rn", { state: "attached", timeout: 20_000 });
  await p.addScriptTag({
    type: "module",
    content: [
      'import { askConfirm } from "/page-kit/ui/dialog-den.js";',
      'import { busyAction } from "/page-kit/ui/busy-den.js";',
      'import { openReport } from "/reports/ui/report-den.js";',
      "window.fitKit = { askConfirm, busyAction, openReport };",
    ].join("\n"),
  });
  await p.waitForFunction(() => "fitKit" in window);
  return p;
}

type Kit = {
  fitKit: {
    askConfirm(o: unknown): Promise<unknown>;
    busyAction(n: string, run: () => Promise<unknown>): Promise<unknown>;
    openReport(): Promise<unknown>;
  };
};

async function open(p: Page, k: string): Promise<string> {
  return p.evaluate(async (kind) => {
    const kit = (window as unknown as Kit).fitKit;
    if (kind === "confirm" || kind === "confirm-tall") {
      void kit.askConfirm({
        title: "Remove it?",
        message: kind === "confirm" ? "It goes." : "A long line. ".repeat(900),
      });
      return '.dk-dlg[data-dk-kind="confirm"]';
    }
    if (kind === "busy") {
      void kit.busyAction("save", () => new Promise(() => {}));
      return "den-busy > .bz-card";
    }
    if (kind === "report") {
      void kit.openReport();
      return ".fb-dlg";
    }
    if (kind === "persona") {
      const d = document.createElement("dialog");
      d.className = "pe-dlg den-ap-dlg";
      d.innerHTML = `<form method="dialog"><h2>Allow?</h2><p>One line.</p></form>`;
      document.body.append(d);
      d.showModal();
      return ".pe-dlg.den-ap-dlg";
    }
    if (kind === "bare-tall") {
      const d = document.createElement("dialog");
      d.className = "fit-bare";
      d.innerHTML = `<div style="height:3000px">Tall.</div>`;
      document.body.append(d);
      d.showModal();
      return ".fit-bare";
    }
    (document.getElementById(kind) as HTMLDialogElement).showModal();
    return `#${kind}`;
  }, k);
}

async function closeAll(p: Page, sel: string): Promise<void> {
  await p.evaluate((q) => {
    for (const d of document.querySelectorAll<HTMLDialogElement>(q))
      d.close?.();
    document.querySelector("den-busy")?.remove();
    document.querySelector(".fit-bare")?.remove();
  }, sel);
}

const SHORT = ["confirm", "busy", "report", "ag-rn", "ag-mv", "persona"];
const TALL = ["confirm-tall", "bare-tall"];

const CASES: Array<{ device: string; noDvh: boolean }> = [
  { device: "iPad Pro 11", noDvh: false },
  { device: "iPad Pro 11 landscape", noDvh: false },
  { device: "iPad (gen 7)", noDvh: false },
  { device: "iPad (gen 7) landscape", noDvh: false },
  { device: "iPad (gen 7)", noDvh: true },
];

function descriptor(name: string): Record<string, unknown> {
  const { defaultBrowserType: _ignored, ...d } = devices[name]!;
  return d;
}

async function done(ctx: BrowserContext): Promise<void> {
  await ctx.unrouteAll({ behavior: "ignoreErrors" });
  await ctx.close();
}

describe("iPad: pop-ups stay centred and fit their content", () => {
  for (const name of ["chromium", "webkit"])
    for (const c of CASES)
      it(`${name}, ${c.device}${c.noDvh ? ", no dvh" : ""}`, async () => {
        const b = browsers[name];
        if (!b) return;
        const ctx = await b.newContext({
          ...descriptor(c.device),
          reducedMotion: "reduce",
        });
        await model(ctx, c.noDvh);
        const p = await agentsPage(ctx);
        const bad: string[] = [];
        for (const k of [...SHORT, ...TALL]) {
          const sel = await open(p, k);
          const card = k === "busy";
          await p.waitForSelector(card ? sel : `${sel}[open]`, {
            timeout: 10_000,
          });
          const m = await p.evaluate((q) => {
            const r = document.querySelector(q)!.getBoundingClientRect();
            return {
              top: r.top,
              bottom: r.bottom,
              h: r.height,
              left: r.left,
              right: r.right,
              vh: window.innerHeight,
              vw: window.innerWidth,
            };
          }, sel);
          const gaps = Math.abs(m.top - (m.vh - m.bottom));
          const cap = TALL.includes(k) ? m.vh - 32 + 1 : m.vh * 0.7;
          const off = card
            ? m.top < 0 || m.left < 0 || m.right > m.vw || m.bottom > m.vh
            : gaps > 3;
          if (m.h > cap || off)
            bad.push(
              `${k}: top ${m.top.toFixed(0)}, bottom gap ${(m.vh - m.bottom).toFixed(0)}, h ${m.h.toFixed(0)} of ${m.vh}`,
            );
          await closeAll(p, sel);
        }
        expect(bad).toEqual([]);
        await done(ctx);
      }, 120_000);

  for (const name of ["chromium", "webkit"])
    it(`${name}: a menu inside a centred dialog sits at its anchor, without popover`, async () => {
      const b = browsers[name];
      if (!b) return;
      const ctx = await b.newContext({
        ...descriptor("iPad Pro 11"),
        reducedMotion: "reduce",
      });
      await model(ctx, false);
      await ctx.addInitScript(() => {
        Object.defineProperty(HTMLElement.prototype, "showPopover", {
          value: undefined,
          configurable: true,
        });
      });
      const p = await agentsPage(ctx);
      const m = await p.evaluate(() => {
        const d = document.createElement("dialog");
        d.innerHTML = `<p style="height:200px">Pick one.</p><button type="button" class="fit-anchor">More</button>`;
        document.body.append(d);
        d.showModal();
        const a = d.querySelector<HTMLElement>(".fit-anchor")!;
        (
          window as unknown as {
            denShell: { openMenu(a: Element, m: unknown): void };
          }
        ).denShell.openMenu(a, {
          label: "More",
          items: [{ label: "One", onSelect() {} }],
        });
        const pop = d.querySelector<HTMLElement>(".den-pop")!;
        const ar = a.getBoundingClientRect();
        const pr = pop.getBoundingClientRect();
        return {
          dTransform: getComputedStyle(d).transform,
          dy: pr.top - (ar.bottom + 6),
          dx: pr.left - ar.left,
        };
      });
      expect(m.dTransform).not.toBe("none");
      expect(Math.abs(m.dy)).toBeLessThanOrEqual(2);
      expect(Math.abs(m.dx)).toBeLessThanOrEqual(2);
      await done(ctx);
    }, 90_000);

  for (const name of ["chromium", "webkit"])
    it(`${name}: at 390×844 Report is a sheet anchored at the bottom`, async () => {
      const b = browsers[name];
      if (!b) return;
      const ctx = await b.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: "reduce",
      });
      await model(ctx, false);
      const p = await agentsPage(ctx);
      await open(p, "report");
      await p.waitForSelector(".fb-dlg[open]", { timeout: 10_000 });
      const m = await p.evaluate(() => {
        const r = document.querySelector(".fb-dlg")!.getBoundingClientRect();
        return {
          top: r.top,
          bottom: r.bottom,
          w: r.width,
          vh: window.innerHeight,
        };
      });
      expect(Math.round(m.w)).toBe(390);
      expect(Math.abs(m.bottom - m.vh)).toBeLessThanOrEqual(1);
      expect(m.top).toBeGreaterThan(0);
      await done(ctx);
    }, 90_000);
});

describe("the vh cap comes before the dvh cap", () => {
  const dialogCap = "max-height:calc(100vh-32px);max-height:calc(100dvh-32px)";
  it.each([
    ["packages/den-ui/src/base.css", dialogCap],
    ["packages/den-ui/src/dialog.css", dialogCap],
    [
      "packages/den-ui/src/busy.css",
      "max-height:min(70vh,520px);max-height:min(70dvh,520px)",
    ],
  ])("%s", (f, cap) => {
    const t = readFileSync(f, "utf8").replace(/\s+/g, "");
    expect(t.indexOf(cap)).toBeGreaterThan(-1);
  });
});
