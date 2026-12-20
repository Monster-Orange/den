import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Route } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { loadPty } from "../../../src/sessions/pty.js";
import { signInPage } from "./helpers/signed-in.js";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
const PTY = loadPty().available;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

type Answer = "removed" | "refused" | "silent";
const ENDS = { removed: "01", refused: "02", silent: "03" };

describe("issue 2224: Remove with its pane's first dial still to come", () => {
  async function removeBeforeDial(id: string, answer: Answer) {
    const before = s!.made.length;
    const host = await connectHost(sessionPaths(s!.stateDir).socket);
    const info = await host.start({
      name: `acme-north:${id}`,
      cwd: s!.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    host.close();
    s!.made[before].exit(3);
    s!.seed({
      id,
      persona: "reviewer",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-north:${id}`,
      resumeToken: `88888888-8888-4888-8888-8888888888${ENDS[answer]}`,
    });
    const ctx = await browser!.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const [newest] = (await (
      await fetch(`${s!.base}/api/changelog`)
    ).json()) as { version: string }[];
    await ctx.addInitScript((v) => {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v ?? "");
    }, newest?.version);
    const p = await ctx.newPage();
    await p.clock.install();
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    const dials: string[] = [];
    p.on("websocket", (w) => {
      if (w.url().includes(`/api/sessions/${info.ref.id}/io`))
        dials.push(w.url());
    });
    await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
    const group = p.locator("#agl details[data-stopped]");
    const row = group.locator(`[data-agent="${id}"]`);
    await row.waitFor({ state: "attached", timeout: 20_000 });
    if ((await group.getAttribute("open")) === null)
      await group.locator("summary").click();
    let held: (r: Route) => void;
    const asked = new Promise<Route>((r) => (held = r));
    await p.route("**/api/session", (r) => held(r));
    await row.locator('[data-kind="agent"]').click();
    await p.locator('[data-agd="open"]').click();
    await p.locator("[data-pane-bar]", { hasText: id }).waitFor();
    const session = await asked;
    expect(dials).toEqual([]);

    await p.route(`**/agents/${id}/remove`, async (r) => {
      const done = answer === "removed" ? await r.fetch() : null;
      await p.unroute("**/api/session");
      const answered = p.waitForResponse("**/api/session");
      await session.continue();
      await answered;
      await p.evaluate(() => fetch("/api/session"));
      if (done) await r.fulfill({ response: done });
      else if (answer === "refused")
        await r.fulfill({ status: 500, json: { ok: false, error: "no" } });
      else await p.clock.fastForward(30_000);
    });
    const redial =
      answer === "removed"
        ? null
        : p.waitForEvent("websocket", (w) => w.url().includes(info.ref.id));
    await row.locator('[data-act="row-more"]').click();
    await p.getByRole("menuitem", { name: "Remove" }).click();
    if (redial) await redial;
    else await row.waitFor({ state: "detached" });
    await p.evaluate(() => fetch("/api/session"));
    await ctx.close();
    return { dials: dials.length, errors };
  }

  it("dials no session the server has just removed", async () => {
    if (!browser || !PTY) return;
    expect(await removeBeforeDial("ender", "removed")).toEqual({
      dials: 0,
      errors: [],
    });
  }, 60_000);

  it("dials again when the Remove is refused", async () => {
    if (!browser || !PTY) return;
    expect((await removeBeforeDial("stayer", "refused")).dials).toBe(1);
  }, 60_000);

  it("dials again when the Remove never answers", async () => {
    if (!browser || !PTY) return;
    expect((await removeBeforeDial("waiter", "silent")).dials).toBe(1);
  }, 60_000);
});

describe("issue 2224: Close shell with its pane's first dial still to come", () => {
  async function closeBeforeDial(answer: "closed" | "refused") {
    const made = (await asPerson(s!.stateDir, () =>
      fetch(`${s!.base}/api/workspaces/north/sessions`, {
        method: "POST",
        headers: {
          ...denAuth(s!.stateDir),
          "content-type": "application/json",
        },
        body: "{}",
      }),
    ).then((r) => r.json())) as { session: { id: string } };
    const id = made.session.id;
    const pty = s!.made.at(-1)!;
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      if (sig === "SIGHUP") setTimeout(() => pty.exit(129), 10);
    };
    const ctx = await browser!.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const [newest] = (await (
      await fetch(`${s!.base}/api/changelog`)
    ).json()) as { version: string }[];
    await ctx.addInitScript((v) => {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v ?? "");
    }, newest?.version);
    const p = await ctx.newPage();
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    const dials: string[] = [];
    p.on("websocket", (w) => {
      if (w.url().includes(`/api/sessions/${encodeURIComponent(id)}/io`))
        dials.push(w.url());
    });
    await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
    let held: (r: Route) => void;
    const asked = new Promise<Route>((r) => (held = r));
    await p.route("**/api/session", (r) => held(r));
    await p.goto(`${s!.base}/agents?ws=north&open=${encodeURIComponent(id)}`);
    const button = p.locator(`.pane[data-id="${id}"] [data-act="close-shell"]`);
    await button.waitFor();
    const session = await asked;
    expect(dials).toEqual([]);

    await p.route("**/close", async (r) => {
      const done = answer === "closed" ? await r.fetch() : null;
      await p.unroute("**/api/session");
      const answered = p.waitForResponse("**/api/session");
      await session.continue();
      await answered;
      await p.evaluate(() => fetch("/api/session"));
      if (done) await r.fulfill({ response: done });
      else await r.fulfill({ status: 500, json: { ok: false, error: "no" } });
    });
    const redial =
      answer === "refused" ? p.waitForEvent("websocket") : Promise.resolve();
    await button.click();
    await redial;
    if (answer === "closed") await button.waitFor({ state: "detached" });
    await p.evaluate(() => fetch("/api/session"));
    await ctx.close();
    return { dials: dials.length, errors };
  }

  it("dials no shell the server has just closed", async () => {
    if (!browser || !PTY) return;
    expect(await closeBeforeDial("closed")).toEqual({ dials: 0, errors: [] });
  }, 60_000);

  it("dials again when the close is refused", async () => {
    if (!browser || !PTY) return;
    expect((await closeBeforeDial("refused")).dials).toBe(1);
  }, 60_000);
});
