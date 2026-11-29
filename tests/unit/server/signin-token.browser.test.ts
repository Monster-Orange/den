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

jest.setTimeout(60_000);

const TOKEN = "fake-oat-token-browser-0123456789abcdef";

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
        'if [ "$1" = secrets ] && [ "$2" = delete ]; then echo "$3" >> "$TMP/deleted"; rm -f "$TMP/kept/$3"; exit 0; fi',
        "exit 1",
      ].join("\n"),
    },
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

async function settingsPage() {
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
  await p.addInitScript(() => {
    (window as unknown as { __copied: string[] }).__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (t: string) => {
          (window as unknown as { __copied: string[] }).__copied.push(t);
        },
      },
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
  await signInPage(p, s!.stateDir, s!.base, "/?settings=agents");
  await p.waitForSelector("[data-keep-token-input]");
  return { p, bodies };
}

describe("#299: Settings › Sign-in token", () => {
  it("Save writes it to the store; it is in no response, the page or the log; the row says set <date>", async () => {
    if (skip()) return;
    const { p, bodies } = await settingsPage();
    const row = p.locator("[data-keep]");
    await expect(
      row.locator("[data-keep-token]").getAttribute("data-keep-token"),
    ).resolves.toBe("missing");
    const input = p.locator("[data-keep-token-input]");
    expect(await input.getAttribute("type")).toBe("password");
    await input.fill(TOKEN);
    const saved = p.waitForResponse(
      (r) =>
        r.url().endsWith("/api/agents/signin-token") &&
        r.request().method() === "POST",
    );
    await p.locator("[data-keep-token-save]").click();
    expect((await saved).status()).toBe(200);
    await p.waitForSelector('[data-keep-token="set"]');
    await p.waitForTimeout(500);
    expect(await input.inputValue()).toBe("");
    expect(await p.locator('[data-keep-token="set"]').textContent()).toMatch(
      /set [A-Z][a-z]{2} \d{1,2}(, 20\d\d)?\b/,
    );
    const kept = path.join(s!.tmp, "kept");
    const files = fs.readdirSync(kept);
    expect(files).toHaveLength(1);
    expect(fs.readFileSync(path.join(kept, files[0]!), "utf-8")).toBe(TOKEN);
    for (const b of bodies) expect(b).not.toContain(TOKEN);
    expect(await p.content()).not.toContain(TOKEN);
    const settings = JSON.stringify(await s!.settingsGet());
    expect(settings).not.toContain(TOKEN);
    expect(settings).toMatch(/"agent_signin":\{"configured":true/);
    expect(s!.log()).not.toContain(TOKEN);
    await p.reload();
    await p.waitForSelector('[data-keep-token="set"]');
    expect(await p.content()).not.toContain(TOKEN);
    await p.context().close();
  });

  it("one line names the only terminal step, with a copy button that copies exactly `claude setup-token`", async () => {
    if (skip()) return;
    const { p } = await settingsPage();
    const line = p.locator("[data-keep-setup]");
    expect(await line.textContent()).toContain("claude setup-token");
    await p.locator("[data-keep-copy]").click();
    expect(
      await p.evaluate(
        () => (window as unknown as { __copied: string[] }).__copied,
      ),
    ).toEqual(["claude setup-token"]);
    await p.context().close();
  });

  it("Clear asks first (the kit's dialog); Cancel keeps it, OK removes it from the store and the row says no token", async () => {
    if (skip()) return;
    const { p, bodies } = await settingsPage();
    await p.locator("[data-keep-token-input]").fill(TOKEN);
    await p.locator("[data-keep-token-save]").click();
    await p.waitForSelector('[data-keep-token="set"]');
    await p.waitForTimeout(500);
    const kept = path.join(s!.tmp, "kept");
    expect(fs.readdirSync(kept)).toHaveLength(1);
    const clear = p.locator("[data-keep-token-clear]");
    expect(await clear.isVisible()).toBe(true);
    await clear.click();
    await p.locator('dialog [data-dk="cancel"]').click();
    await p.waitForTimeout(300);
    expect(fs.readdirSync(kept)).toHaveLength(1);
    await clear.click();
    const removed = p.waitForResponse(
      (r) =>
        r.url().endsWith("/api/agents/signin-token") &&
        r.request().method() === "DELETE",
    );
    await p.locator('dialog [data-dk="ok"]').click();
    const res = await removed;
    expect(
      `${res.status()} ${res.status() === 200 ? "" : await res.text()}`,
    ).toBe("200 ");
    await p.waitForSelector('[data-keep-token="missing"]');
    expect(fs.readdirSync(kept)).toEqual([]);
    expect(fs.readFileSync(path.join(s!.tmp, "deleted"), "utf-8")).toMatch(
      /_AGENT_SIGNIN_TOKEN/,
    );
    expect(await clear.isVisible()).toBe(false);
    for (const b of bodies) expect(b).not.toContain(TOKEN);
    expect(s!.log()).not.toContain(TOKEN);
    await p.context().close();
  });
});
