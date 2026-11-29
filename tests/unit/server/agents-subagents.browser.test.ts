import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/shared/sessions/client.js";
import { sessionPaths } from "../../../src/shared/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

let browser: Browser | null = null;
const servers: AgentsPageServer[] = [];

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
    servers: [...servers],
  });
});

async function withAgent(subagents?: { model?: string; from: string }) {
  const s = await startAgentsPageServer({});
  servers.push(s);
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:scout",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  s.seed({
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: "acme-north:scout",
    ...(subagents ? { subagents } : {}),
  });
  return { s, id: info.ref.id };
}

async function open(s: AgentsPageServer, id: string, width = 1280) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p: Page = await ctx.newPage();
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${s.base}/agents?open=${id}&layout=tabs`);
  await p.waitForSelector("#agl:not([aria-busy]) .agr", { timeout: 20_000 });
  return { p, errors };
}

describe("an agent's subagent model, in its pane bar (den#3)", () => {
  it("the default: 'subagents: sonnet', and the tip says it is Den's default", async () => {
    if (!browser) return;
    const { s, id } = await withAgent({ model: "sonnet", from: "default" });
    const { p, errors } = await open(s, id);
    const tag = p.locator(`.pane[data-id="${id}"] .bar2 [data-subagents]`);
    await tag.waitFor({ timeout: 10_000 });
    expect(await tag.getAttribute("data-subagents")).toBe("sonnet");
    expect((await tag.textContent())?.trim()).toBe("subagents: sonnet");
    expect(await tag.getAttribute("title")).toContain("Explore too");
    expect(await tag.getAttribute("title")).toContain("Den's default");
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("a persona's inherit: 'the runtime's', from its persona", async () => {
    if (!browser) return;
    const { s, id } = await withAgent({ from: "persona" });
    const { p } = await open(s, id);
    const tag = p.locator(`.pane[data-id="${id}"] .bar2 [data-subagents]`);
    await tag.waitFor({ timeout: 10_000 });
    expect(await tag.getAttribute("data-subagents")).toBe("inherit");
    expect((await tag.textContent())?.trim()).toBe("subagents: the runtime's");
    expect(await tag.getAttribute("title")).toContain(
      "Den sets no model for its subagents: its persona's subagent_model is inherit",
    );
    await p.context().close();
  }, 60_000);

  it("a record without one: no tag", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, id);
    await p.locator(`.pane[data-id="${id}"] .bar2`).waitFor();
    expect(await p.locator("[data-subagents]").count()).toBe(0);
    await p.context().close();
  }, 60_000);
});
