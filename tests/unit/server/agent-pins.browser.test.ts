import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
const sid: Record<string, string> = {};
const browsers: Partial<Record<Engine, Browser>> = {};
type Engine = "chromium" | "webkit";
const ENGINES: Engine[] = ["chromium", "webkit"];
beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers[e] = await launchBrowser(pw[e]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ serverAgent: "never" });
  host = await connectHost(sessionPaths(s.stateDir).socket);
  await run("ada", "2026-11-15T01:00:00.000Z");
  await run("bo", "2026-11-15T02:00:00.000Z");
  await run("cy", "2026-11-15T03:00:00.000Z");
  for (const [id, at] of [
    ["dee", "2026-11-15T04:00:00.000Z"],
    ["eve", "2026-11-15T05:00:00.000Z"],
  ])
    s!.seed({
      id,
      persona: "planner",
      workspace: "north",
      startedAt: at,
      stoppedAt: at,
    });
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [host, s],
  });
});

async function run(id: string, startedAt: string): Promise<void> {
  const info = await host!.start({
    name: `acme-north:${id}`,
    cwd: s!.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  sid[id] = info.ref.id;
  s!.seed({
    id,
    persona: "planner",
    workspace: "north",
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: `acme-north:${id}`,
    startedAt,
  });
}

const userFile = () => path.join(s!.tmp, "dist", "config", "local", "user.yml");
type Agents = {
  pins?: string[];
  mine?: string[];
  order?: unknown;
  list_view?: string;
};
const userYml = () =>
  (parseYaml(fs.readFileSync(userFile(), "utf-8")) ?? {}) as {
    agents?: Agents;
  };

function resetAll(): void {
  const u = userYml();
  for (const k of ["pins", "mine", "order", "list_view"] as const)
    delete u.agents?.[k];
  fs.writeFileSync(userFile(), stringifyYaml(u));
}

async function open(
  engine: Engine,
  width = 1280,
  touch = false,
): Promise<Page> {
  const ctx = await browsers[engine]!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
    colorScheme: "light",
    ...(touch ? { hasTouch: true } : {}),
  });
  await seeWhatsNew(ctx, s!.base);
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
    localStorage.removeItem("den-agents-open");
    if (!sessionStorage.getItem("keep-view"))
      localStorage.removeItem("den-agents-by");
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
  await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
  return p;
}

const row = (id: string) => `#agl button[data-id="${id}"]`;
const more = (agent: string) =>
  `#agl [data-agent="${agent}"] [data-act="row-more"]`;

async function chooseItem(p: Page, agent: string, i: number): Promise<void> {
  await p.locator(more(agent)).click();
  await p.locator(`[role="menu"] [role="menuitem"][data-i="${i}"]`).click();
}

async function inBand(p: Page, band: string): Promise<string[]> {
  return p.$$eval(`#agl [data-band="${band}"] [data-agent]`, (els) =>
    els
      .map((e) => (e as HTMLElement).dataset.agent ?? "")
      .filter((x, i, all) => all.indexOf(x) === i),
  );
}

async function viewTab(p: Page, by: string): Promise<void> {
  const saved = p.waitForResponse(
    (r) => r.url().endsWith("/api/settings") && r.request().method() === "POST",
  );
  await p.locator(`[data-by-switch] button[data-by="${by}"]`).click();
  await saved;
}

async function until(p: Page, band: string, want: string[]): Promise<void> {
  await p
    .waitForFunction(
      ([b, w]) => {
        const ids = [
          ...document.querySelectorAll(`#agl [data-band="${b}"] [data-agent]`),
        ]
          .map((e) => (e as HTMLElement).dataset.agent ?? "")
          .filter((x, i, all) => all.indexOf(x) === i);
        return JSON.stringify(ids) === JSON.stringify(w);
      },
      [band, want] as [string, string[]],
      { timeout: 8000 },
    )
    .catch(() => undefined);
  expect(await inBand(p, band)).toEqual(want);
}

describe.each(ENGINES)("Issue 2546 in %s: pins and My order", (engine) => {
  const skip = () => !browsers[engine] || !s;

  it("a pinned agent sits in Pinned, first, with its state badge, running or stopped; reload and a Den restart keep it", async () => {
    if (skip()) return;
    resetAll();
    const p = await open(engine);
    expect(await p.locator('#agl [data-band="pinned"]').count()).toBe(0);
    await chooseItem(p, "cy", 0);
    await until(p, "pinned", ["cy"]);
    expect(
      await p.$$eval("#agl [data-band]", (bs) =>
        bs.slice(0, 2).map((b) => (b as HTMLElement).dataset.band),
      ),
    ).toEqual(["this-den", "pinned"]);
    expect(
      await p
        .locator(`#agl [data-band="pinned"] button[data-id="${sid.cy}"]`)
        .getAttribute("data-attn"),
    ).toBeTruthy();
    expect(userYml().agents?.pins).toEqual(["cy"]);
    await chooseItem(p, "dee", 0);
    await until(p, "pinned", ["dee", "cy"]);
    expect(
      await p.locator('#agl [data-band="pinned"] [data-agent="dee"]').count(),
    ).toBeGreaterThan(0);
    expect(
      await p.locator('#agl details[data-stopped] [data-agent="dee"]').count(),
    ).toBe(0);
    await p.reload();
    await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
    await until(p, "pinned", ["dee", "cy"]);
    await s!.webDown();
    await s!.webUp();
    await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
    await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
    await until(p, "pinned", ["dee", "cy"]);
    resetAll();
    await p.context().close();
  }, 90_000);

  it("Alt+↓ moves inside Pinned; Alt+P unpins; in My order Alt+↑ moves an agent whatever its state, and it is kept", async () => {
    if (skip()) return;
    resetAll();
    const p = await open(engine);
    await chooseItem(p, "cy", 0);
    await until(p, "pinned", ["cy"]);
    await chooseItem(p, "ada", 0);
    await until(p, "pinned", ["ada", "cy"]);
    await p.locator(row(sid.ada)).focus();
    await p.keyboard.press("Alt+ArrowDown");
    await until(p, "pinned", ["cy", "ada"]);
    expect(userYml().agents?.pins).toEqual(["cy", "ada"]);
    await p.locator(row(sid.ada)).focus();
    await p.keyboard.press("Alt+KeyP");
    await until(p, "pinned", ["cy"]);
    expect(userYml().agents?.pins).toEqual(["cy"]);
    await viewTab(p, "mine");
    await until(p, "mine", ["dee", "eve", "ada", "bo"]);
    await p.locator(row(sid.bo)).focus();
    await p.keyboard.press("Alt+ArrowUp");
    await until(p, "mine", ["dee", "eve", "bo", "ada"]);
    expect(userYml().agents?.mine).toEqual(["dee", "eve", "bo", "ada"]);
    await p.reload();
    await viewTab(p, "mine");
    await until(p, "mine", ["dee", "eve", "bo", "ada"]);
    resetAll();
    await p.context().close();
  }, 90_000);

  it("the Agents list view setting and the page's view tab follow each other", async () => {
    if (skip()) return;
    resetAll();
    const p = await open(engine);
    await viewTab(p, "project");
    await p.evaluate(() => sessionStorage.setItem("keep-view", "1"));
    const box = await openSettingRow(p, s!.base, "agents.list_view");
    const saved = p.waitForResponse(
      (r) => r.url().includes("/api/") && r.request().method() === "POST",
    );
    await box.locator('input[type="radio"][value="mine"]').click();
    await pressFooterSave(p);
    await saved;
    await p.goto(`${s!.base}/agents?ws=north`);
    await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
    expect(
      await p
        .locator('[data-by-switch] button[data-by="mine"]')
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await viewTab(p, "need");
    expect(userYml().agents?.list_view).toBe("need");
    resetAll();
    await p.context().close();
  }, 90_000);

  it("the chosen list view is the same in every browser; group stays this browser's own", async () => {
    if (skip()) return;
    resetAll();
    const reload = async (p: Page): Promise<void> => {
      await p.reload();
      await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
    };
    const pressed = (p: Page, by: string): Promise<string | null> =>
      p
        .locator(`[data-by-switch] button[data-by="${by}"]`)
        .getAttribute("aria-pressed");
    const one = await open(engine);
    await one.evaluate(() => sessionStorage.setItem("keep-view", "1"));
    await one.evaluate(() => localStorage.setItem("den-agents-by", "project"));
    await reload(one);
    expect(await pressed(one, "project")).toBe("true");
    await viewTab(one, "need");
    const two = await open(engine);
    await viewTab(two, "mine");
    await reload(one);
    expect(await pressed(one, "mine")).toBe("true");
    await one.evaluate(() => localStorage.setItem("den-agents-by", "group"));
    await reload(one);
    expect(await pressed(one, "need")).toBe("true");
    expect(
      await one.evaluate(() => localStorage.getItem("den-agents-by")),
    ).toBe("group");
    resetAll();
    await one.context().close();
    await two.context().close();
  }, 90_000);

  it("at 390 wide the row's ⋯ is 44 px tall and pins; nothing scrolls sideways", async () => {
    if (skip()) return;
    resetAll();
    const p = await open(engine, 390, true);
    const box = (await p.locator(more("ada")).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    await chooseItem(p, "ada", 0);
    await until(p, "pinned", ["ada"]);
    expect(userYml().agents?.pins).toEqual(["ada"]);
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    resetAll();
    await p.context().close();
  }, 90_000);
});
