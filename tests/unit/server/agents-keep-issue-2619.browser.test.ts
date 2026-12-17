import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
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

async function withAgent(launchd?: string, extra: object = {}) {
  const s = await startAgentsPageServer(launchd ? { launchd } : {});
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
    ...extra,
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
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
    timeout: 20_000,
  });
  return { p, errors };
}

describe("an open issue keeps a worker (issue 2619): the list says why", () => {
  it("a running agent kept for its open issue carries a keeps tag with the code issue and a worded reason in every language", async () => {
    if (!browser) return;
    const { s, id } = await withAgent(undefined, { keptFor: ["issue"] });
    const { p, errors } = await open(s, id);
    const card = p.locator(`#agl button[data-id="${id}"]`);
    await card.waitFor({ timeout: 10_000 });
    const tag = card.locator("[data-keeps]");
    await tag.waitFor({ timeout: 10_000 });
    expect(await tag.getAttribute("data-keeps")).toBe("issue");
    expect(await tag.textContent()).not.toContain("ag.keep.why");
    for (const lang of ["en", "es", "ja"]) {
      const text = readFileSync(
        join(process.cwd(), "src/ui/server/public/i18n", `${lang}.js`),
        "utf-8",
      );
      expect(text).toContain('"ag.keep.why.issue"');
    }
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);
});
