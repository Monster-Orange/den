import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { openMore } from "./helpers/settings-popup.js";

jest.setTimeout(60_000);

const TOKEN = "fake-account-b-browser-0123456789abcdef";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "secrets:\n  provider: doppler\n",
    scripts: {
      doppler: [
        'if [ "$1" = "--version" ]; then echo "v3.0.0"; exit 0; fi',
        'mkdir -p "$TMP/kept"',
        'if [ "$1" = secrets ] && [ "$2" = set ]; then cat > "$TMP/kept/$3"; exit 0; fi',
        'if [ "$1" = secrets ] && [ "$2" = get ]; then [ -s "$TMP/kept/$3" ] && cat "$TMP/kept/$3" && exit 0; exit 1; fi',
        "exit 1",
      ].join("\n"),
    },
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

describe("issue 339: Settings › sign-in accounts", () => {
  it("Add account, Set sign-in token, Move up: its own item, the order kept, the token never shown", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    await p.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const st = document.createElement("style");
        st.textContent = "#cl-overlay{display:none!important}";
        document.head.appendChild(st);
      });
    });
    const bodies: string[] = [];
    p.on("response", async (r) => {
      try {
        bodies.push(await r.text());
      } catch {
        /* empty */
      }
    });
    await signInPage(p, s!.stateDir, s!.base, "/?settings=agents.keep_running");
    const KR = "agents.keep_running";
    const UP = `[data-dn-action^="${KR}|up|den-claude|"]`;
    const UP_B = `[data-dn-action="${KR}|up|den-claude|2"]`;
    const FORM_B = `form[data-den-act="${KR}|acct|den-claude|2"]`;
    const order = () =>
      p.$$eval(UP, (els) =>
        els.map((e) => e.getAttribute("data-dn-action")!.split("|").pop()),
      );
    const add = p.locator(`[data-dn-action="${KR}|add|den-claude"]`);
    await add.waitFor({ state: "attached" });
    await openMore(p);
    expect(await p.locator(UP).count()).toBe(0);
    await add.click();
    await p.waitForSelector(UP_B);
    expect(await p.locator(UP).count()).toBe(2);
    const b = p.locator(`[data-entry="${KR}.acct.den-claude"] li`, {
      has: p.locator(UP_B),
    });
    expect(await b.textContent()).toContain("Claude account B");
    const input = p.locator(`${FORM_B} input[name="token"]`);
    expect(await input.getAttribute("placeholder")).toBeNull();
    expect(await p.locator(`form[data-den-act="${KR}|token"]`).count()).toBe(0);
    expect(await input.getAttribute("type")).toBe("password");
    await input.fill(TOKEN);
    await p.locator(`${FORM_B} button[type="submit"]`).click();
    await p.waitForSelector(`${FORM_B} input[name="token"][placeholder]`);
    expect(await input.inputValue()).toBe("");
    const kept = fs.readdirSync(path.join(s!.tmp, "kept"));
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(/AGENT_SIGNIN_TOKEN_DEN_CLAUDE_2$/);
    expect(fs.readFileSync(path.join(s!.tmp, "kept", kept[0]!), "utf-8")).toBe(
      TOKEN,
    );
    await p.locator(UP_B).click();
    await p.waitForFunction(
      (sel) =>
        document
          .querySelector(sel)
          ?.getAttribute("data-dn-action")
          ?.endsWith("|2") === true,
      UP,
    );
    await p.reload();
    await p.waitForSelector(UP_B, { state: "attached" });
    expect((await order()).indexOf("2")).toBe(0);
    expect(await order()).toHaveLength(2);
    for (const x of bodies) expect(x).not.toContain(TOKEN);
    expect(await p.content()).not.toContain(TOKEN);
    expect(JSON.stringify(await s!.settingsGet())).not.toContain(TOKEN);
    expect(s!.log()).not.toContain(TOKEN);
    await ctx.close();
  });
});
