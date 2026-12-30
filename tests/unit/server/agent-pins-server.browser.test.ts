import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signInPage } from "./helpers/signed-in.js";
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
  s = await startAgentsPageServer({});
  host = await connectHost(sessionPaths(s.stateDir).socket);
  await run("north", "ada", "2026-11-15T01:00:00.000Z");
  await run("north", "cy", "2026-11-15T03:00:00.000Z");
  await run("den-server", "srv", "2026-11-15T02:00:00.000Z");
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [host, s],
  });
});

async function run(ws: string, id: string, startedAt: string): Promise<void> {
  const info = await host!.start({
    name: `acme-${ws}:${id}`,
    cwd: ws === "north" ? s!.wsDir(ws) : s!.tmp,
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  sid[id] = info.ref.id;
  s!.seed({
    id,
    persona: "planner",
    workspace: ws,
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: `acme-${ws}:${id}`,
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
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
  return p;
}

const row = (id: string) => `#agl button[data-id="${id}"]`;
const more = (agent: string) =>
  `#agl [data-agent="${agent}"] [data-act="row-more"]`;

async function chooseFirst(p: Page, agent: string): Promise<void> {
  await p.locator(more(agent)).click();
  await p.locator('[role="menu"] [role="menuitem"][data-i="0"]').click();
}

async function inBand(p: Page, band: string): Promise<string[]> {
  return p.$$eval(`#agl [data-band="${band}"] [data-agent]`, (els) =>
    els
      .map((e) => (e as HTMLElement).dataset.agent ?? "")
      .filter((x, i, all) => all.indexOf(x) === i),
  );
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

async function switchView(p: Page, by: string): Promise<void> {
  const save = (r: { method(): string; url(): string }) =>
    r.method() === "POST" && r.url().endsWith("/api/settings");
  const button = p.locator(`[data-by-switch] button[data-by="${by}"]`);
  let clicked = false;
  const sent = p.waitForRequest(save).then(
    () => true,
    () => false,
  );
  const answered = p
    .waitForResponse((r) => save(r.request()))
    .catch(async (e: Error) => {
      const pressed = await button
        .getAttribute("aria-pressed", { timeout: 1000 })
        .catch(() => "unreadable");
      throw new Error(
        `view "${by}": ${(await sent) ? "a POST /api/settings went out, but its answer never came" : "no POST /api/settings went out"}; ` +
          `the click ${clicked ? "finished" : "never finished"}; the button's aria-pressed is ${pressed}. ${e.message}`,
      );
    });
  await Promise.all([
    answered,
    button.click().then(() => {
      clicked = true;
    }),
  ]);
}

describe.each(ENGINES)("Issue 2546 in %s: the server agent pins", (engine) => {
  const skip = () => !browsers[engine] || !s;

  it("the Den agent sits first in This Den, not in Pinned, and has no pin control", async () => {
    if (skip()) return;
    resetAll();
    const p = await open(engine);
    await p.locator(row(sid.srv)).waitFor({ timeout: 20_000 });
    await until(p, "this-den", ["srv"]);
    await p.locator(row(sid.srv)).focus();
    await p.keyboard.press("Alt+KeyP");
    await until(p, "pinned", []);
    expect(userYml().agents?.pins ?? []).toEqual([]);
    await p.locator(more("srv")).click();
    const items = await p.$$eval('[role="menu"] [role="menuitem"]', (els) =>
      els.map((e) => (e as HTMLElement).textContent ?? ""),
    );
    await p.keyboard.press("Escape");
    expect(items.length).toBeGreaterThan(0);
    expect(
      await p.locator('#agl [data-band="this-den"] [data-grip]').count(),
    ).toBe(0);
    await chooseFirst(p, "ada");
    await until(p, "pinned", ["ada"]);
    await until(p, "this-den", ["srv"]);
    await p.goto(`${s!.base}/agents?ws=north`);
    await p.locator(row(sid.cy)).waitFor({ timeout: 20_000 });
    for (const by of ["project", "mine", "need"]) {
      await switchView(p, by);
      await p
        .locator(
          `[data-by-switch] button[data-by="${by}"][aria-pressed="true"]`,
        )
        .waitFor();
      await until(p, "this-den", ["srv"]);
      expect(
        await p.locator('#agl [data-band="pinned"] [data-agent="srv"]').count(),
      ).toBe(0);
    }
    expect(await p.locator('#agl [data-agent="srv"]').count()).toBe(1);
    await p.context().close();
  }, 90_000);

  it("an old pin on the Den agent is ignored: one copy, in This Den only", async () => {
    if (skip()) return;
    resetAll();
    const u = userYml();
    u.agents = { ...(u.agents ?? {}), pins: ["srv", "ada"] };
    fs.writeFileSync(userFile(), stringifyYaml(u));
    const p = await open(engine);
    await p.locator(row(sid.srv)).waitFor({ timeout: 20_000 });
    await until(p, "this-den", ["srv"]);
    await until(p, "pinned", ["ada"]);
    expect(await p.locator('#agl [data-agent="srv"]').count()).toBe(1);
    expect(await p.locator("#agl [data-none]").count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("shows each row's project badge whole, its bottom border included", async () => {
    if (skip()) return;
    resetAll();
    for (const width of [1280, 390]) {
      const p = await open(engine, width);
      const badges = p.locator("#agl [data-meta] [data-ptag]");
      await p
        .locator(row(sid.srv))
        .locator("[data-meta] [data-ptag]")
        .waitFor();
      const over = await badges.evaluateAll((els) =>
        els.map(
          (e) =>
            e.getBoundingClientRect().bottom -
            (e.closest("[data-meta]") as HTMLElement).getBoundingClientRect()
              .bottom,
        ),
      );
      expect(Math.max(...over)).toBeLessThanOrEqual(0);
      await p.context().close();
    }
  }, 60_000);
});
