import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { denAuth } from "./helpers/den-auth.js";
import { asPersonIf } from "./helpers/as-person.js";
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
let agent = "";
let token = "";

async function call(
  method: string,
  p: string,
  body?: unknown,
  as: "person" | "agent" = "person",
): Promise<Record<string, unknown>> {
  const r = await asPersonIf(as === "person", s.stateDir, () =>
    fetch(`${s.base}${p}`, {
      method,
      headers: {
        ...(as === "person"
          ? denAuth(s.stateDir)
          : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  if (r.status !== 200) throw new Error(`${p} ${r.status}`);
  return (await r.json().catch(() => ({}))) as Record<string, unknown>;
}

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  await call("POST", "/api/workspaces/north/agents", { persona: "planner" });
  pty = s.made.at(-1)!;
  token = actorTokenOf(pty.opts.env) ?? "";
  const rows = (await call("GET", "/api/sessions?ws=north")).sessions as {
    agent: string;
  }[];
  agent = rows.map((r) => r.agent).find(Boolean) ?? "";
  pty.emit("ready-1813\r\n$ ");
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const waitingWhy = async (): Promise<string | undefined> =>
  (
    (await call("GET", "/api/sessions?ws=north")).sessions as {
      agent: string;
      waitingWhy?: string;
    }[]
  ).find((r) => r.agent === agent)?.waitingWhy;

const ask = () =>
  call(
    "POST",
    "/api/agents/self/attention",
    { event: "waiting", why: "asked", text: "A or B?" },
    "agent",
  );

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(f: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + 10_000;
  while (!(await f())) {
    if (Date.now() > end) throw new Error("timeout");
    await pause(100);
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
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  await ctx.addInitScript((v) => {
    localStorage.setItem("den-changelog-seen", v);
    localStorage.setItem("acme-changelog-seen", v);
  }, newest?.version ?? "");
  const p = await ctx.newPage();
  await signInPage(p, s.stateDir, s.base, path);
  return p;
}

async function answerIn(p: Page): Promise<void> {
  const area = p.getByRole("textbox", { name: "Terminal input" });
  await area.waitFor({ state: "attached", timeout: 15_000 });
  await p.waitForFunction(() =>
    document.body.textContent?.includes("ready-1813"),
  );
  await area.focus();
  let at = pty.writes.length;
  const sent = () => Buffer.concat(pty.writes.slice(at)).toString();
  await p.keyboard.type("b");
  await until(() => sent().includes("b"));
  expect(await waitingWhy()).toBe("asked");
  at = pty.writes.length;
  await p.keyboard.press("Enter");
  await until(() => sent().length > 0);
  expect(sent()).toBe("\r");
  await until(async () => (await waitingWhy()) === undefined);
}

describe("an answer typed in the agent's terminal on Den's page ends the question", () => {
  it("stays while nobody types", async () => {
    if (!browser) return;
    await ask();
    await pause(10_000);
    expect(await waitingWhy()).toBe("asked");
  }, 30_000);

  it.each([
    ["the Agents page", false],
    ["the phone", true],
  ] as const)(
    "%s",
    async (_where, phone) => {
      if (!browser) return;
      await ask();
      const p = await page(phone, `/agents?project=north&agent=${agent}`);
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
        `#den-bell-pop [data-kind="waiting"]:has(a[data-peek="${agent}"]) a[data-bell="open"]`,
      )
      .click({ timeout: 10_000 });
    await p.locator("dialog#den-peek[open]").waitFor({ timeout: 10_000 });
    await answerIn(p);
    await p.context().close();
  }, 60_000);
});
