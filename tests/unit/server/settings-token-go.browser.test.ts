import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { builtinEntry } from "../../../src/shared/agents/catalog.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import { openSettingRow } from "./helpers/settings-popup.js";

jest.setTimeout(60_000);

const ENGINES = ["chromium", "webkit"] as const;
const browsers: Partial<Record<(typeof ENGINES)[number], Browser>> = {};
let s: AgentsPageServer | null = null;
const DOCS = builtinEntry("den-claude")!.signIn!.docs!;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers[e] = await launchBrowser(pw[e]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "secrets:\n  provider: doppler\n",
    scripts: {
      doppler: [
        'if [ "$1" = "--version" ]; then echo "v3.0.0"; exit 0; fi',
        "exit 1",
      ].join("\n"),
    },
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

async function open(
  e: (typeof ENGINES)[number],
  signin: Record<string, unknown>,
  accounts?: unknown[],
): Promise<Page> {
  const ctx = await browsers[e]!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, s!.base);
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  const p = await ctx.newPage();
  await p.route("**/api/settings", async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const res = await r.fetch();
    const body = (await res.json()) as Record<string, unknown>;
    body.keep_running_after_logout = true;
    body.agent_signin = {
      ...(body.agent_signin as Record<string, unknown>),
      ...signin,
    };
    if (accounts) body.agent_accounts = accounts;
    await r.fulfill({ response: res, json: body });
  });
  await signInPage(p, s!.stateDir, s!.base, "/");
  await openSettingRow(p, s!.base, "agents.keep_running");
  await p.waitForSelector("[data-keep-token-go]", { timeout: 20_000 });
  return p;
}

const TOKEN_INPUT =
  'dialog[open] form[data-den-act="agents.keep_running|token"] input[name="token"]';
const ACCT_A_INPUT =
  'dialog[open] form[data-den-act="agents.keep_running|acct|den-claude|a"] input[name="token"]';

describe.each(ENGINES)("issue 399 in %s: the sign-in token line", (e) => {
  it.each([
    ["no token", { configured: false, mode: "token" }, "missing"],
    [
      "an old one",
      { configured: true, old: true, age_days: 340, mode: "token" },
      "old",
    ],
  ] as const)(
    "%s: plain words, the vendor's docs, and Sign-in token focuses the field",
    async (_name, signin, state) => {
      if (!browsers[e] || !s) return;
      const p = await open(e, signin);
      const line = p.locator(`[data-keep-token="${state}"]`);
      const says = (await line.textContent()) ?? "";
      expect(says).not.toMatch(/setup-token|agents token set|\bthen\b/);
      expect(says).toContain(
        `Claude Code makes ${state === "old" ? "a new one" : "one"} when you sign in to it (its sign-in docs); paste it into Sign-in token below.`,
      );
      const docs = line.locator("a[data-keep-token-docs]");
      expect(await docs.getAttribute("href")).toBe(DOCS);
      expect(await docs.getAttribute("target")).toBe("_blank");
      const row = (await p.locator("body").textContent()) ?? "";
      expect(row).not.toMatch(/claude setup-token, then/);

      const input = p.locator(TOKEN_INPUT);
      expect(await input.evaluate((el) => document.activeElement === el)).toBe(
        false,
      );
      const before = p.url();
      await line.locator("[data-keep-token-go]").click();
      await p.waitForFunction(
        (sel) => document.activeElement?.matches?.(sel) === true,
        TOKEN_INPUT,
        undefined,
        { timeout: 5000 },
      );
      expect(p.url()).toBe(before);
      await p.context().close();
    },
  );

  it("two Claude Code accounts (issue 339): Sign-in token focuses the first account's field", async () => {
    if (!browsers[e] || !s) return;
    const p = await open(e, { configured: false, mode: "token" }, [
      {
        runtime: "den-claude",
        name: "Claude Code",
        account: "Claude",
        accounts: [
          { id: "a", letter: "A", configured: false, first: true },
          { id: "b", letter: "B", configured: false },
        ],
      },
    ]);
    await p.locator(ACCT_A_INPUT).waitFor();
    await p.locator("[data-keep-token-go]").click();
    await p.waitForFunction(
      (sel) => document.activeElement?.matches?.(sel) === true,
      ACCT_A_INPUT,
      { timeout: 5000 },
    );
    await p.context().close();
  });
});
