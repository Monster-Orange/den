import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { nameResizeLoops } from "./helpers/resize-loop.js";

const errors: string[] = [];

describe.each(["chromium", "webkit"] as const)("issue 448 in %s", (name) => {
  let browser: Browser | null = null;
  let s: AgentsPageServer | null = null;
  let latest = "";

  beforeAll(async () => {
    try {
      const pw = await import("playwright");
      const kind = pw[name];
      browser = await launchBrowser(kind);
    } catch (err) {
      if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
      throw err;
    }
    s = await startAgentsPageServer();
    latest =
      (
        (await (await fetch(`${s.base}/api/changelog`)).json()) as {
          version: string;
        }[]
      )[0]?.version ?? "";
  }, 90_000);

  afterAll(async () => {
    await closeBrowserSuite({ browsers: [browser], servers: [s] });
  });

  const skip = () => !browser;

  async function open(path: string): Promise<Page> {
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 860 },
      reducedMotion: "reduce",
    });
    await ctx.addInitScript((v) => {
      try {
        for (const k of ["den-changelog-seen", "acme-changelog-seen"])
          localStorage.setItem(k, v);
      } catch {
        /* empty */
      }
    }, latest);
    await nameResizeLoops(ctx, (line) => errors.push(`${name}: ${line}`));
    const p = await ctx.newPage();
    const faults: string[] = [];
    netFaults.set(p, faults);
    p.on("requestfailed", (q) =>
      faults.push(`${q.method()} ${q.url()}: ${q.failure()?.errorText}`),
    );
    p.on("response", (q) => {
      if (q.status() >= 400)
        faults.push(`${q.request().method()} ${q.url()}: ${q.status()}`);
    });
    p.on("console", (m) => {
      if (m.type() === "error") faults.push(`console: ${m.text()}`);
    });
    p.on("pageerror", (e) => {
      if (leaving.has(p) && refusedOwnFetch(e.message)) return;
      errors.push(`${name}: ${e.message}`);
    });
    p.on("framenavigated", (f) => {
      if (f === p.mainFrame()) leaving.delete(p);
    });
    await signInPage(p, s!.stateDir, s!.base, path);
    return p;
  }

  const keyed = (p: Page) =>
    p.evaluate(
      () =>
        (document.activeElement?.closest(".pane") as HTMLElement | null)
          ?.dataset.id ?? null,
    );

  const leaving = new Set<Page>();
  const netFaults = new Map<Page, string[]>();
  const refusedOwnFetch = (msg: string) =>
    msg.endsWith(" due to access control checks.") &&
    msg.includes(`/${new URL(s!.base).host}/`);

  async function railTerminal(p: Page) {
    try {
      await clickRailTerminal(p);
    } catch (err) {
      console.error(
        `${name}: no terminal at ${p.url()}; failed requests and errors:\n${netFaults.get(p)?.join("\n") || "none"}`,
      );
      throw err;
    }
  }

  async function clickRailTerminal(p: Page) {
    leaving.add(p);
    await p.locator('#den-rail [data-nav="terminal"]').click();
    await p.waitForURL(/terminal=1/).catch(() => {});
    await p.waitForFunction(() => !location.search.includes("terminal="));
    await p.waitForSelector(".pane[data-id] .xterm-rows");
    await p
      .waitForFunction(
        () => Boolean(document.activeElement?.closest(".pane[data-id]")),
        null,
        { timeout: 10_000 },
      )
      .catch(() => {});
    await p.waitForTimeout(500);
  }

  const openIds = (p: Page) =>
    (new URL(p.url()).searchParams.get("open") ?? "")
      .split(",")
      .filter(Boolean);

  let first = "";
  let second = "";

  it("two clicks on the rail's Terminal give one shell, in front with the keyboard", async () => {
    if (skip()) return;
    const p = await open("/services?ws=north");
    const before = s!.made.length;
    await railTerminal(p);
    expect(s!.made.length).toBe(before + 1);
    first = openIds(p)[0] ?? "";
    expect(first).toBeTruthy();
    await railTerminal(p);
    expect(s!.made.length).toBe(before + 1);
    expect(openIds(p)).toEqual([first]);
    expect(await keyed(p)).toBe(first);
    expect(await p.locator(`.pane[data-id="${first}"]`).isVisible()).toBe(true);
  }, 120_000);

  it("New terminal in the shell's bar starts another one", async () => {
    if (skip() || !first) return;
    const p = await open(`/terminals?ws=north&open=${first}`);
    const btn = p.locator(`.pane[data-id="${first}"] [data-act="new-shell"]`);
    await btn.waitFor();
    expect((await btn.textContent())?.trim()).toBe("New terminal");
    const before = s!.made.length;
    await btn.click();
    await p.waitForFunction(
      (n) =>
        (new URLSearchParams(location.search).get("open") ?? "").split(",")
          .length === n,
      2,
    );
    expect(s!.made.length).toBe(before + 1);
    second = openIds(p).find((x) => x !== first) ?? "";
    expect(second).toBeTruthy();
    expect(s!.made.at(-1)!.opts.cwd).toBe(s!.wsDir("north"));
  }, 120_000);

  it("with two running, the rail opens the one used last", async () => {
    if (skip() || !first || !second) return;
    const before = s!.made.length;
    const p = await open(`/terminals?ws=north&open=${first}`);
    await p.waitForSelector(`.pane[data-id="${first}"] .xterm-screen`);
    await p.click(`.pane[data-id="${first}"] .xterm-screen`);
    await p.waitForTimeout(300);
    await railTerminal(p);
    expect(await keyed(p)).toBe(first);
    const q = await open(`/terminals?ws=north&open=${second}`);
    await q.waitForSelector(`.pane[data-id="${second}"] .xterm-screen`);
    await q.click(`.pane[data-id="${second}"] .xterm-screen`);
    await q.waitForTimeout(300);
    await railTerminal(q);
    expect(await keyed(q)).toBe(second);
    expect(s!.made.length).toBe(before);
  }, 120_000);

  it("the second click stays in the project of the first, not the first project", async () => {
    if (skip()) return;
    const p = await open("/services?ws=south");
    const before = s!.made.length;
    await railTerminal(p);
    expect(s!.made.length).toBe(before + 1);
    expect(s!.made.at(-1)!.opts.cwd).toBe(s!.wsDir("south"));
    const south = openIds(p)[0] ?? "";
    expect(south).toBeTruthy();
    await railTerminal(p);
    expect(s!.made.length).toBe(before + 1);
    expect(await keyed(p)).toBe(south);
  }, 120_000);
});

it("no page errors", () => {
  expect(errors).toEqual([]);
});
