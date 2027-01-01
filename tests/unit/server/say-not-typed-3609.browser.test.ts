import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signInPage } from "./helpers/signed-in.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { catalogOf } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

const TEXT = "please-read-the-plan";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let pty: AgentsPageServer["made"][number];
let sid = "";
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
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
  sid = info.ref.id;
  pty = s.made.at(-1)!;
  s.seed({
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: sid },
    sessionName: "acme-north:scout",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

const said = (lang: string, key: string) =>
  catalogOf(lang)[key]!.replace("{name}", "scout");

async function send(lang: string, key: string): Promise<void> {
  expect(await s!.settings({ language: lang })).toBe(200);
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, s!.base);
  const p: Page = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  try {
    await signInPage(
      p,
      s!.stateDir,
      s!.base,
      `/p/north/agents/scout?context=${encodeURIComponent("https://example.test/plan")}`,
    );
    const form = `[data-id="${sid}"] form`;
    await p.fill(`${form} textarea`, TEXT);
    await p.click(`${form} button[type="submit"]`);
    await until(
      `the composer to say ${key}`,
      async () =>
        (await p.innerText(`${form} [role="status"]`)) === said(lang, key),
      { timeout: 40_000 },
    );
    expect(await p.inputValue(`${form} textarea`)).toBe(TEXT);
  } finally {
    await ctx.close();
  }
}

const LANGS = ["en", "es", "ja"];

describe("issue 3609: the composer says why a running agent didn't get the message", () => {
  it("the input box holds other words: it wasn't typed, in en, es and ja", async () => {
    if (skip()) return;
    pty.emit("\x1b[2J\x1b[H> my own half written words");
    for (const lang of LANGS) await send(lang, "say.notTyped");
    await s!.settings({ language: null });
  }, 180_000);

  it("typed but never shown: it may still be in the box, in en, es and ja", async () => {
    if (skip()) return;
    pty.write = (b: Buffer) => void pty.writes.push(b);
    pty.emit("\x1b[2J\x1b[H> ");
    for (const lang of LANGS) await send(lang, "say.notSubmitted");
    await s!.settings({ language: null });
    expect(errors).toEqual([]);
  }, 180_000);
});
