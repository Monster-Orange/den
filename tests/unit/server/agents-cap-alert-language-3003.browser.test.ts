import { afterAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { helpFor } from "../../../src/ui/server/known-refusals.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

const CAP = {
  ok: false,
  code: "cap",
  error: "1 agent is running and agents.max_concurrent is 1",
};

let browser: Browser | null = null;
const servers: AgentsPageServer[] = [];

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers });
});

async function titleAtCap(
  chosen: string | null,
  accept: string,
): Promise<string | null> {
  if (!browser) {
    try {
      const { chromium } = await import("playwright");
      browser = await launchBrowser(chromium);
    } catch (err) {
      if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return null;
      throw err;
    }
  }
  const s = await startAgentsPageServer({
    userYml: `${chosen ? `language: ${chosen}\n` : ""}agents:\n  max_concurrent: 1\n`,
  });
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
  });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
    extraHTTPHeaders: { "accept-language": accept },
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p = await ctx.newPage();
  await p.goto(`${s.base}/agents?ws=north`);
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
    timeout: 20_000,
  });
  await p.click("#ag-start");
  await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
  await p.click('#ag-persona [data-pid="planner"]');
  await p.click("#ag-go");
  await p.waitForFunction(
    () => document.querySelectorAll("#agl button[data-id]").length >= 2,
    undefined,
    { timeout: 30_000 },
  );
  await p.click("#ag-start");
  await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
  await p.click('#ag-persona [data-pid="planner"]');
  await p.click("#ag-go");
  const card = p.locator('den-busy > [data-bz-card][data-state="known"]');
  await card.waitFor({ timeout: 30_000 });
  const title = await card.locator("h2").textContent();
  await ctx.close();
  return title;
}

describe("issue 3003: the limit alert speaks the language chosen in Den, not the browser's", () => {
  it("Den set to Japanese with an English browser: the alert is Japanese", async () => {
    const title = await titleAtCap("ja", "en");
    if (title === null) return;
    expect(title).toBe(helpFor("cap", CAP, "ja")!.title);
    expect(title).not.toBe(helpFor("cap", CAP, "en")!.title);
  });

  it("Den set to English with a Japanese browser: the alert is English", async () => {
    const title = await titleAtCap("en", "ja");
    if (title === null) return;
    expect(title).toBe(helpFor("cap", CAP, "en")!.title);
  });

  it("no language chosen: English, like the pages, whatever the browser sends", async () => {
    const title = await titleAtCap(null, "es");
    if (title === null) return;
    expect(title).toBe(helpFor("cap", CAP, "en")!.title);
  });
});
