import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { notificationDeps } from "../../../src/notifications/notification-service.js";
import { isOpenAsk } from "../../../src/notifications/notifications.js";
import { signInPage } from "./helpers/signed-in.js";
import type { ScriptedPty } from "../sessions/helpers/fake-pty.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer;
let pty: ScriptedPty;
const PLANNER = "/agents?project=north&agent=planner";

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:planner",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  pty = s.made.at(-1)!;
  s.seed({
    id: "planner",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: "acme-north:planner",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const openAsks = () =>
  notificationDeps()
    .store.list()
    .filter((n) => n.subject === "agent:planner" && isOpenAsk(n)).length;

async function ask(): Promise<void> {
  await notificationDeps().attention.event("planner", "north", {
    event: "waiting",
    why: "asked",
    text: "A or B?",
  });
}

async function until(f: () => boolean): Promise<void> {
  const end = Date.now() + 10_000;
  while (!f()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function page(phone: boolean, path: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: phone
      ? { width: 390, height: 844 }
      : { width: 1280, height: 800 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, s.stateDir, s.base, path);
  return p;
}

async function answerIn(p: Page): Promise<void> {
  const area = p.getByRole("textbox", { name: "Terminal input" });
  await area.waitFor({ state: "attached", timeout: 15_000 });
  const before = pty.writes.length;
  const live = Date.now() + 20_000;
  while (!Buffer.concat(pty.writes.slice(before)).toString().includes("a")) {
    if (Date.now() > live) throw new Error("terminal-not-live");
    await area.focus();
    await p.keyboard.type("a");
    await new Promise((r) => setTimeout(r, 200));
  }
  let at = pty.writes.length;
  const sent = () => Buffer.concat(pty.writes.slice(at)).toString();
  await p.keyboard.type("b");
  await p.keyboard.press("Shift+Enter");
  await until(() => sent().includes("b"));
  expect(openAsks()).toBe(1);
  at = pty.writes.length;
  await p.keyboard.press("Enter");
  await until(() => sent().includes("\r"));
  await until(() => openAsks() === 0);
  expect(notificationDeps().attention.waitingNow().has("planner")).toBe(false);
}

describe("an answer typed in the agent's terminal on Den's page ends the question", () => {
  it.each([
    ["the Agents page", false],
    ["the phone", true],
  ] as const)(
    "%s",
    async (_where, phone) => {
      if (!browser) return;
      await ask();
      const p = await page(phone, PLANNER);
      await answerIn(p);
      await p.context().close();
    },
    60_000,
  );

  it("the peek panel", async () => {
    if (!browser) return;
    await ask();
    const p = await page(false, "/services");
    await p.click("#den-bell");
    await p
      .locator(
        '#den-bell-pop [data-kind="waiting"]:has(a[data-peek="planner"]) a[data-bell="open"]',
      )
      .click();
    await p.locator("dialog#den-peek[open]").waitFor({ timeout: 10_000 });
    await answerIn(p);
    await p.context().close();
  }, 60_000);
});
