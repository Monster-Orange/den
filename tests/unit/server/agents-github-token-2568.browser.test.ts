import { afterAll, beforeAll, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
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
  const { chromium } = await import("playwright");
  browser = await launchBrowser(chromium);
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [...servers] });
});

it("issue 2568: the row is marked and the header line links the fix", async () => {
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
  s.seed({
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: "acme-north:scout",
    githubToken: { code: "unreadable", reason: "why-2568" },
  });
  host.close();
  const ctx = await browser!.newContext({
    viewport: { width: 390, height: 844 },
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p = await ctx.newPage();
  await p.goto(`${s.base}/agents`);
  const row = p
    .locator('#agl:not([aria-busy]) [data-agent="scout"]')
    .getByRole("button").first();
  await row
    .locator('[data-github-row="unreadable"]')
    .waitFor({ timeout: 20_000 });
  await row.click();
  const note = p.locator('#agr [data-github-token="unreadable"]');
  await note.waitFor({ timeout: 20_000 });
  expect(await note.locator("a").getAttribute("href")).toBe(
    "/settings?q=github",
  );
  const box = (await note.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await note.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await ctx.close();
}, 90_000);
