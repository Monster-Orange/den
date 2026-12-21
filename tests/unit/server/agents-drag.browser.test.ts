import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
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
type Engine = "chromium";
const ENGINES: Engine[] = ["chromium"];
beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers[e] = await launchBrowser(pw[e]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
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
const list = (name: string) => `#agl [data-sort-list="${name}"]`;
const names = (p: Page, name: string) =>
  p.$$eval(`${list(name)} [data-sort-row]`, (els) =>
    els.map((e) => (e as HTMLElement).dataset.sortRow ?? ""),
  );

async function until(p: Page, name: string, want: string[]): Promise<void> {
  const wait = p.waitForFunction(
    ([sel, expected]) =>
      JSON.stringify(
        [...document.querySelectorAll(`${sel} [data-sort-row]`)].map(
          (e) => (e as HTMLElement).dataset.sortRow,
        ),
      ) === expected,
    [list(name), JSON.stringify(want)] as const,
    { timeout: 10_000 },
  );
  await wait.catch(async () => {
    expect(await names(p, name)).toEqual(want);
  });
}

async function lift(p: Page, agent: string): Promise<void> {
  const from = `#agl [data-sort-row="${agent}"]`;
  await p.hover(from);
  const g = (await p.locator(`${from} [data-grip]`).boundingBox())!;
  await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await p.mouse.down();
  await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + 8, { steps: 2 });
}

async function carry(p: Page, target: string, part: number): Promise<void> {
  const t = (await p.locator(target).boundingBox())!;
  await p.mouse.move(t.x + 60, t.y + t.height * part, { steps: 8 });
}

async function drop(p: Page): Promise<void> {
  await p.evaluate(() => {
    const el = document.querySelector("#ag-order-live");
    if (el) el.textContent = "";
  });
  await p.mouse.up();
  await p.waitForFunction(
    () => document.querySelector("#ag-order-live")?.textContent !== "",
  );
}

const over = (agent: string) => `#agl [data-sort-row="${agent}"]`;

async function viewMine(p: Page): Promise<void> {
  await p.locator('[data-by-switch] button[data-by="mine"]').click();
  await p.locator(list("mine")).waitFor({ timeout: 10_000 });
}

async function pin(p: Page, agent: string): Promise<void> {
  await p.locator(`#agl [data-agent="${agent}"] [data-act="row-more"]`).click();
  await p.locator('[role="menu"] [role="menuitem"][data-i="0"]').click();
  await p.locator(`${list("pinned")} [data-sort-row="${agent}"]`).waitFor();
}

describe("Agents list drag (issue 2546)", () => {
  it("in My order, a ghost follows, the row moves live, and the place survives a reload", async () => {
    if (!browsers.chromium) return;
    resetAll();
    const p = await open("chromium");
    await viewMine(p);
    await until(p, "mine", ["dee", "eve", "ada", "bo", "cy"]);
    await lift(p, "cy");
    await carry(p, over("dee"), 0.25);
    expect(await p.locator("#agl [data-sort-ghost]").count()).toBe(1);
    expect(await p.locator("#agl [data-sort-ghost] [data-l]").count()).toBe(1);
    expect(
      await p.locator(`${over("cy")}`).getAttribute("data-sort-label"),
    ).toMatch(/1\D+5/);
    expect((await names(p, "mine")).join()).toMatch(/^cy,/);
    await p.mouse.up();
    await until(p, "mine", ["cy", "dee", "eve", "ada", "bo"]);
    await p.evaluate(() => sessionStorage.setItem("keep-view", "1"));
    await p.reload();
    await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
    await until(p, "mine", ["cy", "dee", "eve", "ada", "bo"]);
    await p.context().close();
  }, 60_000);

  it("Esc puts the row back and saves nothing", async () => {
    if (!browsers.chromium) return;
    resetAll();
    const p = await open("chromium");
    await viewMine(p);
    const posts: string[] = [];
    p.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/order"))
        posts.push(r.url());
    });
    await lift(p, "cy");
    await carry(p, over("ada"), 0.25);
    await p.keyboard.press("Escape");
    await p.mouse.up();
    await until(p, "mine", ["dee", "eve", "ada", "bo", "cy"]);
    expect(posts).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("dragging into Pinned pins at that place, within Pinned reorders, and out of it unpins", async () => {
    if (!browsers.chromium) return;
    resetAll();
    const p = await open("chromium");
    await viewMine(p);
    await pin(p, "ada");
    await lift(p, "cy");
    await carry(p, over("ada"), 0.25);
    await drop(p);
    await until(p, "pinned", ["cy", "ada"]);
    expect(userYml().agents?.pins).toEqual(["cy", "ada"]);
    await lift(p, "ada");
    await carry(p, over("cy"), 0.25);
    await drop(p);
    await until(p, "pinned", ["ada", "cy"]);
    expect(userYml().agents?.pins).toEqual(["ada", "cy"]);
    await lift(p, "cy");
    await carry(p, over("eve"), 0.75);
    await carry(p, over("eve"), 0.75);
    await drop(p);
    await until(p, "pinned", ["ada"]);
    await until(p, "mine", ["dee", "eve", "cy", "bo"]);
    expect(userYml().agents?.mine).toEqual(["dee", "eve", "cy", "bo"]);
    await p.context().close();
  }, 60_000);

  it("in the Need view a row stays inside its section", async () => {
    if (!browsers.chromium) return;
    resetAll();
    const p = await open("chromium");
    await until(p, "band:idle", ["ada", "bo", "cy"]);
    await lift(p, "cy");
    await carry(p, "#agl details[data-stopped] summary", 0.5);
    expect(await names(p, "band:idle")).toContain("cy");
    await carry(p, over("ada"), 0.25);
    await p.mouse.up();
    await until(p, "band:idle", ["cy", "ada", "bo"]);
    await p.context().close();
  }, 60_000);

  it("in the Need view, dragging out of Pinned into its own section unpins", async () => {
    if (!browsers.chromium) return;
    resetAll();
    const p = await open("chromium");
    await pin(p, "cy");
    const home = await p
      .locator(`${over("ada")}`)
      .evaluate(
        (e) => (e.closest("[data-sort-list]") as HTMLElement).dataset.sortList!,
      );
    await lift(p, "cy");
    await carry(p, over("ada"), 0.25);
    await drop(p);
    const cy = '[data-sort-row="cy"]';
    await p.locator(`${list(home)} ${cy}`).waitFor();
    expect(await p.locator(`${list("pinned")} ${cy}`).count()).toBe(0);
    expect(userYml().agents?.pins ?? []).not.toContain("cy");
    await p.context().close();
  }, 60_000);

  it("Settings: Unpin all and Reset my order clear what was kept", async () => {
    if (!browsers.chromium) return;
    resetAll();
    const p = await open("chromium");
    await viewMine(p);
    await pin(p, "ada");
    await lift(p, "cy");
    await carry(p, over("dee"), 0.25);
    await drop(p);
    expect(userYml().agents?.mine?.length).toBeGreaterThan(0);
    for (const [entry, key, gone] of [
      ["agents.pins", "agents_pins", "pins"],
      ["agents.my_order", "agents_mine", "mine"],
    ] as const) {
      const box = await openSettingRow(p, s!.base, entry);
      const button = box.locator(`[data-agents-reset="${key}"]`);
      expect(await button.isDisabled()).toBe(false);
      const saved = p.waitForResponse(
        (r) =>
          r.url().endsWith("/api/settings") && r.request().method() === "POST",
      );
      await button.click();
      expect((await saved).status()).toBe(200);
      await box.locator(`[data-agents-reset="${key}"]:disabled`).waitFor();
      expect(userYml().agents?.[gone]).toBeUndefined();
    }
    await p.context().close();
  }, 90_000);
});
