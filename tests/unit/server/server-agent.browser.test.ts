import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
  });
});

async function open(
  s: AgentsPageServer,
  at: string,
  before?: (p: Page) => Promise<void>,
): Promise<Page> {
  const latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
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
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  if (before) await before(p);
  await signInPage(p, s.stateDir, s.base, at);
  return p;
}

const settled = (p: Page) =>
  p.waitForFunction(
    () => {
      const l = document.getElementById("agl");
      return (
        !!l &&
        !l.hasAttribute("aria-busy") &&
        !l.querySelector("[role=status][aria-label]")
      );
    },
    null,
    { timeout: 20_000 },
  );

describe("a fresh Den", () => {
  let s: AgentsPageServer | null = null;
  beforeAll(async () => {
    if (browser) s = await startAgentsPageServer({ fresh: true });
  }, 60_000);
  afterAll(async () => {
    await closeBrowserSuite({
      servers: [s],
    });
  });

  it("opens on its own agent: started by itself in a terminal, reading only until allowed", async () => {
    if (!browser) return;
    const p = await open(s!, "/");
    expect(await p.locator("#den-shell").getAttribute("data-page")).toBe(
      "server-agent",
    );
    await p.waitForSelector(".sa-term .xterm", { timeout: 20_000 });
    expect((await p.locator("h1").textContent())?.trim()).toBe("Acme agent");
    expect(await p.locator('[data-note="reads-only"]').isVisible()).toBe(true);
    const href = await p.locator("#sa-open").getAttribute("href");
    expect(href).toMatch(/^\/agents\?open=/);
    expect(await p.locator("#sa-open").isVisible()).toBe(true);
    expect(s!.made).toHaveLength(1);
    const pty = s!.made[0];
    expect(pty.opts.cwd).toBe(path.join(s!.tmp, "dist"));
    expect(pty.args[pty.args.length - 1]).toMatch(
      /Let's set up Acme\. Where are your repos\?/,
    );
    const mcp = JSON.parse(
      fs.readFileSync(pty.args[pty.args.indexOf("--mcp-config") + 1], "utf-8"),
    ) as { mcpServers: Record<string, { args: string[] }> };
    expect(Object.values(mcp.mcpServers)[0].args).toEqual(
      expect.arrayContaining(["--workspace", "den-server"]),
    );
    expect(fs.existsSync(s!.ran)).toBe(false);
    await p.reload();
    await p.waitForSelector(".sa-term .xterm", { timeout: 20_000 });
    expect(s!.made).toHaveLength(1);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("gate 0.4.44: Trust goes within a check of the prompt clearing, however long the page was open; a stale check hides it; a click checks first", async () => {
    if (!browser) return;
    let prompt: unknown = { kind: "trust", folder: "/dist" };
    let hang = false;
    const posts: string[] = [];
    const p = await open(s!, "/server-agent", async (pg) => {
      await pg.clock.install();
      await pg.route("**/api/server-agent", async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        if (hang) return;
        const r = await route.fetch();
        const j = (await r.json()) as Record<string, unknown>;
        await route.fulfill({
          response: r,
          json: { ...j, prompt, promptCheckMs: 2000 },
        });
      });
      await pg.route("**/api/server-agent/trust", async (route) => {
        posts.push(route.request().postData() ?? "");
        await route.fulfill({ json: { ok: true, typed: true } });
      });
    });
    const yes = '[data-act="trust-yes"]';
    const shown = (state: "visible" | "detached") =>
      p.waitForSelector(yes, { state, timeout: 8_000 });
    await shown("visible");
    await p.clock.runFor(100_000);
    await shown("visible");
    prompt = null;
    await p.clock.runFor(2_500);
    await shown("detached");
    prompt = { kind: "trust", folder: "/dist" };
    await p.clock.runFor(10_500);
    await shown("visible");
    hang = true;
    await p.clock.runFor(6_500);
    await shown("detached");
    hang = false;
    await p.clock.runFor(2_500);
    await shown("visible");
    prompt = null;
    await p.click(yes);
    await shown("detached");
    expect(posts).toEqual([]);
    await p.context().close();
  }, 90_000);
});

describe("a fresh Den with no runtime", () => {
  let s: AgentsPageServer | null = null;
  beforeAll(async () => {
    if (browser)
      s = await startAgentsPageServer({ fresh: true, runtime: "missing" });
  }, 60_000);
  afterAll(async () => {
    await closeBrowserSuite({
      servers: [s],
    });
  });

  it("shows how to install one and the manual path, and starts nothing", async () => {
    if (!browser) return;
    const p = await open(s!, "/");
    await p.waitForSelector('[data-note="manual"]', { timeout: 20_000 });
    const steps = await p.locator(".sa-steps li").allTextContents();
    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatch(/^cd \S/);
    expect(steps.slice(1)).toEqual([
      "./bin/acme repo add <path>",
      "./bin/acme up",
    ]);
    expect(await p.locator('[data-note="no-runtime"]').isVisible()).toBe(true);
    expect(await p.locator(".sa-term").count()).toBe(0);
    expect(s!.made).toHaveLength(0);
    await p.context().close();
  }, 60_000);
});

describe("after setup", () => {
  let s: AgentsPageServer | null = null;
  beforeAll(async () => {
    if (browser)
      s = await startAgentsPageServer({
        userYml: "agents:\n  unasked_exit_window_minutes: 0\n",
      });
  }, 60_000);
  afterAll(async () => {
    await closeBrowserSuite({
      servers: [s],
    });
  });

  it("is off the rail (0.4.45); its page never starts it by itself; Start runs it", async () => {
    if (!browser) return;
    const p = await open(s!, "/local-dev");
    await p.locator('.den-rail [data-nav="agents"]').waitFor();
    expect(await p.locator('.den-rail [data-nav="server-agent"]').count()).toBe(
      0,
    );
    await p.goto(`${s!.base}/server-agent`);
    await p.waitForSelector('[data-note="idle"]', { timeout: 20_000 });
    expect(s!.made).toHaveLength(0);
    await p.locator('button[data-act="start"]').click();
    await p.waitForSelector(".sa-term .xterm", { timeout: 20_000 });
    expect(s!.made).toHaveLength(1);
    await p.context().close();
  }, 60_000);

  it("0.4.46 Start fresh: asks first; Cancel does nothing; yes stops it, removes it and starts a new conversation", async () => {
    if (!browser) return;
    const p = await open(s!, "/server-agent");
    await p.waitForSelector(".sa-term .xterm", { timeout: 20_000 });
    const n = s!.made.length;
    for (const pty of s!.made) {
      const kill = pty.kill.bind(pty);
      pty.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => pty.exit(143), 5);
      };
    }
    const fresh = p.locator('button[data-act="fresh"]');
    await fresh.click();
    const dlg = p.locator("dialog.sa-fresh-dlg");
    await dlg.waitFor({ state: "visible" });
    expect(await dlg.getAttribute("role")).toBe("alertdialog");
    await expect(dlg.textContent()).resolves.toContain(
      "This ends the Acme agent's conversation. Start a new one?",
    );
    await dlg.locator('[data-saf="cancel"]').click();
    await dlg.waitFor({ state: "hidden" });
    expect(s!.made.length).toBe(n);
    await fresh.click();
    await dlg.locator('[data-saf="go"]').click();
    const until = Date.now() + 20_000;
    while (s!.made.length < n + 1 && Date.now() < until)
      await new Promise((r) => setTimeout(r, 100));
    expect(s!.made.length).toBe(n + 1);
    expect(s!.made.at(-1)!.args).not.toContain("--resume");
    await p.waitForSelector(".sa-term .xterm", { timeout: 20_000 });
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("Agents ranks it by its state like any agent, tagged Server (issue 773)", async () => {
    if (!browser) return;
    const p = await open(s!, "/agents");
    const row = p.locator("#agl div[data-band] button[data-kind]", {
      hasText: "Acme agent",
    });
    await row.waitFor({ timeout: 20_000 });
    expect(await row.locator('[data-ptag="server"]').count()).toBe(1);
    expect(
      await p.evaluate(
        () =>
          [...document.querySelectorAll('#agl [data-ws="den-server"]')].filter(
            (e) => !e.closest("[data-band]"),
          ).length,
      ),
    ).toBe(0);
    const band = await row.evaluate((e) =>
      e.closest("[data-band]")?.getAttribute("data-band"),
    );
    expect(["needs", "done", "working", "idle"]).toContain(band);
    await p.context().close();
  }, 60_000);

  const listed = async (by: string, at: string, exited = false) => {
    const p = await open(s!, at, async (pg) => {
      await pg.addInitScript((v) => {
        localStorage.setItem("den-agents-by", v);
      }, by);
    });
    await settled(p);
    if (exited)
      await p
        .locator("#agl", { hasText: "Exited" })
        .waitFor({ timeout: 20_000 });
    const n = await p
      .locator("#agl [data-id], #agl button[data-kind]", {
        hasText: "Acme agent",
      })
      .count();
    await p.context().close();
    return n > 0;
  };
  const VIEWS = ["need", "project", "mine", "group", "standing"];

  it("a project picked: the server agent is still listed, running, in each view the page offers (issue 773, changed)", async () => {
    if (!browser) return;
    const got: Record<string, boolean> = {};
    for (const by of VIEWS) got[by] = await listed(by, "/agents?ws=north");
    expect(got).toEqual({
      need: true,
      project: true,
      mine: true,
      group: true,
      standing: true,
    });
  }, 180_000);

  it("a project picked: the server agent is still listed once stopped, in each view the page offers", async () => {
    if (!browser) return;
    for (const pty of s!.made) pty.exit(143);
    const got: Record<string, boolean> = {};
    for (const by of VIEWS)
      got[by] = await listed(by, "/agents?ws=north", true);
    expect(got).toEqual({
      need: true,
      project: true,
      mine: true,
      group: true,
      standing: true,
    });
  }, 180_000);

  it("issue 2920: a server agent that ended is not brought back behind the page's back; it stays Exited", async () => {
    if (!browser) return;
    const before = s!.made.length;
    const end = Date.now() + 15_000;
    while (Date.now() < end && s!.made.length === before)
      await new Promise((r) => setTimeout(r, 250));
    expect(s!.made).toHaveLength(before);
    expect(await listed("project", "/agents?ws=north", true)).toBe(true);
  }, 60_000);

  it("Remove all stopped neither counts nor removes the server agent", async () => {
    if (!browser) return;
    s!.seed({
      id: "gone-1",
      persona: "reviewer",
      workspace: "north",
      stoppedAt: "2026-11-06T10:00:00.000Z",
    });
    const BUTTON = '#agl [data-act="remove-stopped"]';
    const p = await open(s!, "/agents?ws=north");
    await settled(p);
    await p.locator(BUTTON).waitFor({ timeout: 20_000 });
    expect(await p.locator(BUTTON).getAttribute("data-n")).toBe("1");
    await p.locator(BUTTON).click();
    await p.waitForFunction(
      () => !document.querySelector('#agl [data-act="remove-stopped"]'),
      null,
      { timeout: 20_000 },
    );
    expect(await p.locator("#agl", { hasText: "Acme agent" }).count()).toBe(1);
    expect(await p.locator(BUTTON).count()).toBe(0);
    const all = await open(s!, "/agents");
    await settled(all);
    expect(await all.locator("#agl", { hasText: "Acme agent" }).count()).toBe(
      1,
    );
    expect(await all.locator(BUTTON).count()).toBe(0);
    await all.context().close();
    await p.context().close();
  }, 90_000);

  it("⌘K has Ask the Acme agent, which opens it", async () => {
    if (!browser) return;
    const p = await open(s!, "/agents");
    await p.waitForSelector("#agl:not([aria-busy])", { timeout: 20_000 });
    await p.keyboard.press("Control+k");
    await p.waitForSelector(".den-pal");
    await p.keyboard.type("ask");
    const first = p.locator("#den-pal-o-0 .den-pal-l");
    await first.waitFor();
    expect((await first.textContent())?.trim()).toBe("Ask the Acme agent");
    const rows = await p.locator("#den-pal-list .den-pal-l").allTextContents();
    expect(rows.some((r) => r.includes("den-server"))).toBe(false);
    await p.keyboard.press("Enter");
    await p.waitForURL(/\/server-agent$/);
    await p.context().close();
  }, 60_000);
});
