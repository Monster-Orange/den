import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const AXE = require.resolve("axe-core/axe.min.js");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"];

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let stub: http.Server | null = null;
let latest = "";
const errors: string[] = [];

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["firefox", "webkit"].includes(process.env.DEN_HELPERS_BROWSER ?? "")
        ? process.env.DEN_HELPERS_BROWSER
        : "chromium"
    ) as "chromium" | "firefox" | "webkit";
    browser = await launchBrowser(pw[engine]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  stub = http.createServer((_q, r) => r.end("ok"));
  await new Promise<void>((r) => stub!.listen(0, "localhost", r));
  const stubUrl = `http://localhost:${(stub.address() as AddressInfo).port}`;
  s = await startAgentsPageServer({
    serverAgent: "never",
    health: { notes: `${stubUrl}/health` },
  });
  expect(await s.settings({ shell: { pins: ["notes"] } })).toBe(200);
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s, stub],
  });
});

type Scheme = "light" | "dark";
type Size = { name: string; width: number; height: number };
const SIZES: Size[] = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];
const phone = (z: Size) => z.width < 640;

async function page(
  url: string,
  scheme: Scheme,
  z: Size,
  init?: () => void,
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: z.width, height: z.height },
    reducedMotion: "reduce",
    colorScheme: scheme,
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, latest);
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  await p.emulateMedia({ colorScheme: scheme });
  p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  await signInPage(p, s!.stateDir, s!.base, url);
  return p;
}

async function openRail(p: Page, z: Size): Promise<void> {
  await p.waitForSelector('.den-rail [data-pin="notes"]', {
    state: "attached",
  });
  if (phone(z)) {
    await p.click(".den-menu-btn");
    await p.waitForSelector("body.den-rail-open");
  }
  await p.waitForSelector('.den-rail [data-visit="notes"]', {
    timeout: 20_000,
  });
}

async function view(p: Page, scope: string): Promise<void> {
  await p.waitForFunction(() => "denShell" in window);
  await p.evaluate(async (v) => {
    await (
      window as unknown as {
        denShell: { api(m: string, u: string, b: unknown): Promise<unknown> };
      }
    ).denShell.api("POST", "/api/scope", { scope: v });
  }, scope);
}

interface Found {
  id: string;
  impact: string | null;
  targets: string[];
}
interface Scan {
  present: boolean;
  passes: number;
  violations: Found[];
}

async function scan(p: Page, sel: string, widen?: string): Promise<Scan> {
  await p.addScriptTag({ path: AXE });
  return p.evaluate(
    async ({ sel, widen, tags }) => {
      const el = document.querySelector(sel);
      if (!el) return { present: false, passes: 0, violations: [] };
      const root = (widen && el.closest(widen)) || el;
      const axe = (
        window as unknown as {
          axe: {
            run(
              ctx: Element,
              opts: unknown,
            ): Promise<{
              passes: unknown[];
              violations: {
                id: string;
                impact: string | null;
                nodes: { target: unknown[] }[];
              }[];
            }>;
          };
        }
      ).axe;
      const r = await axe.run(root, {
        runOnly: { type: "tag", values: tags },
        resultTypes: ["violations", "passes"],
      });
      return {
        present: true,
        passes: r.passes.length,
        violations: r.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          targets: v.nodes.map((n) => n.target.map(String).join(" ")),
        })),
      };
    },
    { sel, widen, tags: TAGS },
  );
}

function report(what: string, r: Scan): string {
  if (!r.violations.length) return `${what}: clean`;
  return [
    `${what}: ${r.violations.length} violation(s)`,
    ...r.violations.map(
      (v) => `  ${v.id} (${v.impact ?? "?"}): ${v.targets.join(", ")}`,
    ),
  ].join("\n");
}

function expectClean(what: string, r: Scan): void {
  expect([what, r.present]).toEqual([what, true]);
  expect([what, r.passes > 0]).toEqual([what, true]);
  expect(report(what, r)).toBe(`${what}: clean`);
}

const SURFACES: {
  name: string;
  run(scheme: Scheme, z: Size): Promise<Scan>;
}[] = [
  {
    name: "the rail",
    async run(scheme, z) {
      const p = await page("/services", scheme, z);
      await openRail(p, z);
      const r = await scan(p, "#den-rail", '[role="dialog"]');
      await p.context().close();
      return r;
    },
  },
  {
    name: "the pinned-service panel",
    async run(scheme, z) {
      const p = await page("/services", scheme, z);
      await openRail(p, z);
      await p.click('.den-rail [data-pin="notes"]');
      await p.waitForSelector(".den-svp[role='dialog']");
      const r = await scan(p, ".den-svp");
      await p.context().close();
      return r;
    },
  },
  {
    name: "the Start agent dialog",
    async run(scheme, z) {
      const p = await page("/agents?start=1", scheme, z);
      await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
      await p.waitForSelector('#ag-persona [data-pid="planner"]');
      const r = await scan(p, "#ag-dlg[open]");
      await p.context().close();
      return r;
    },
  },
  {
    name: "the Graph's outside-this-View line",
    async run(scheme, z) {
      const p = await page("/services", scheme, z);
      await view(p, "north");
      try {
        await p.goto(`${s!.base}/graph#focus=blog`);
        await p.waitForSelector(".dg-out button", { timeout: 20_000 });
        return await scan(p, ".dg-out");
      } finally {
        await view(p, "all");
        await p.context().close();
      }
    },
  },
  {
    name: "the Settings pop-up",
    async run(scheme, z) {
      const p = await page("/?settings=general", scheme, z);
      await p.waitForSelector(
        'dialog#dn-settings[open] section[data-pane="general"]:not([hidden]) [data-entry]',
        { timeout: 20_000 },
      );
      await p.waitForSelector('ul[aria-label="Linked devices"]', {
        timeout: 20_000,
      });
      const r = await scan(p, "dialog#dn-settings[open]");
      await p.context().close();
      return r;
    },
  },
  {
    name: "the Account pop-up",
    async run(scheme, z) {
      const p = await page("/?account=profile", scheme, z);
      await p.waitForSelector(
        'dialog#dn-account[open] section[data-pane="profile"]:not([hidden]) [data-entry]',
        { timeout: 20_000 },
      );
      const r = await scan(p, "dialog#dn-account[open]");
      await p.context().close();
      return r;
    },
  },
  {
    name: "the server agent's page",
    async run(scheme, z) {
      const p = await page("/server-agent", scheme, z);
      await p.waitForSelector('[data-note="never"]', { timeout: 20_000 });
      const r = await scan(p, "#den-content");
      await p.context().close();
      return r;
    },
  },
];

interface RegPage {
  id: string;
  href: string;
}

async function registryPages(init?: () => void): Promise<RegPage[]> {
  const p = await page("/services", "light", SIZES[0], init);
  try {
    await p.waitForFunction(() => "denShell" in window);
    await p.evaluate(
      () =>
        new Promise<void>((done) =>
          (
            window as unknown as {
              denShellQueue: { push(f: () => void): void };
            }
          ).denShellQueue.push(() => setTimeout(done, 0)),
        ),
    );
    return await p.evaluate(() =>
      (
        window as unknown as { denShell: { pages(): RegPage[] } }
      ).denShell.pages(),
    );
  } finally {
    await p.context().close();
  }
}

async function scanPage(href: string, scheme: Scheme, z: Size): Promise<Scan> {
  const p = await page(href, scheme, z);
  try {
    await p.waitForSelector("#den-content", { timeout: 20_000 });
    await p.waitForFunction(() => "denShell" in window);
    await p
      .waitForLoadState("networkidle", { timeout: 5_000 })
      .catch(() => undefined);
    await p
      .waitForFunction(
        () => !document.querySelector('#den-content [aria-busy="true"]'),
        undefined,
        { timeout: 5_000 },
      )
      .catch(() => undefined);
    return await scan(p, "#den-content");
  } finally {
    await p.context().close();
  }
}

async function scanAll(
  pages: RegPage[],
  scheme: Scheme,
  z: Size,
): Promise<{ visited: string[]; reports: string[] }> {
  const visited: string[] = [];
  const reports: string[] = [];
  for (const pg of pages) {
    const what = `${pg.href}, ${scheme}, ${z.name}`;
    let r: Scan;
    try {
      r = await scanPage(pg.href, scheme, z);
    } catch (err) {
      reports.push(`${what}: did not load (${(err as Error).message})`);
      continue;
    }
    if (!r.present || r.passes === 0) {
      reports.push(`${what}: nothing scanned`);
      continue;
    }
    visited.push(pg.href);
    reports.push(report(what, r));
  }
  return { visited, reports };
}

const PROBE: RegPage = { id: "a11y-probe", href: "/services?a11y-probe=1" };

describe("every page in the nav registry", () => {
  let registry: RegPage[] = [];
  const runs = new Map<string, string[]>();

  beforeAll(async () => {
    if (!browser || !s) return;
    registry = await registryPages();
  }, 60_000);

  it("the registry has the rail's pages, Settings among them", () => {
    if (!browser || !s) return;
    const hrefs = registry.map((r) => r.href);
    expect(registry).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ href: "/services" }),
        { id: "settings", href: "?settings=general" },
      ]),
    );
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  for (const z of SIZES)
    for (const scheme of ["light", "dark"] as Scheme[])
      it(`axe finds no violation on any of them, ${scheme}, ${z.name} (${z.width}×${z.height})`, async () => {
        if (!browser || !s) return;
        const { visited, reports } = await scanAll(registry, scheme, z);
        runs.set(`${scheme} ${z.name}`, visited);
        expect(reports.filter((r) => !r.endsWith(": clean"))).toEqual([]);
      }, 600_000);

  it("every registry page had an a11y run, in every scheme and size", () => {
    if (!browser || !s) return;
    const want = registry.map((r) => r.href).sort();
    for (const z of SIZES)
      for (const scheme of ["light", "dark"] as Scheme[]) {
        const key = `${scheme} ${z.name}`;
        expect([key, (runs.get(key) ?? []).slice().sort()]).toEqual([
          key,
          want,
        ]);
      }
  });

  it("the list follows the registry: a page added to it is visited", async () => {
    if (!browser || !s) return;
    const withProbe = await registryPages(() => {
      const w = window as unknown as {
        denShellQueue?: unknown[] | { push(f: unknown): void };
      };
      w.denShellQueue = w.denShellQueue || [];
      (w.denShellQueue as { push(f: unknown): void }).push(
        (sh: { registerNav(n: unknown): void }) =>
          sh.registerNav({
            id: "a11y-probe",
            label: "A11y probe",
            group: "develop",
            href: "/services?a11y-probe=1",
          }),
      );
    });
    expect(registry.map((r) => r.href)).not.toContain(PROBE.href);
    expect(withProbe).toContainEqual(PROBE);
    const { visited } = await scanAll(withProbe, "light", SIZES[0]);
    expect(visited).toContain(PROBE.href);
  }, 600_000);
});

describe("axe finds no violation", () => {
  for (const surface of SURFACES)
    for (const z of SIZES)
      for (const scheme of ["light", "dark"] as Scheme[])
        it(`${surface.name}, ${scheme}, ${z.name} (${z.width}×${z.height})`, async () => {
          if (!browser || !s) return;
          const what = `${surface.name}, ${scheme}, ${z.name}`;
          expectClean(what, await surface.run(scheme, z));
        }, 60_000);

  it("a scan of nothing fails", async () => {
    if (!browser || !s) return;
    const p = await page("/services", "light", SIZES[0]);
    const r = await scan(p, ".den-no-such-thing");
    await p.context().close();
    expect(r.present).toBe(false);
    expect(() => expectClean("nothing", r)).toThrow();
  }, 60_000);

  it("raised no page errors", () => {
    expect(errors).toEqual([]);
  });
});
