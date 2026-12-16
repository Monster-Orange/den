import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { openMore } from "./helpers/settings-popup.js";

const SHOTS = process.env.DEN_AGENTS_SHOTS;
const PW = "open-sesame-test";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ sudoPassword: PW, elevatedUp: true });
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;
const errors: string[] = [];

async function page(url: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
    const w = window as unknown as {
      EventSource: typeof EventSource;
      __sse: { type?: string; url?: string }[];
    };
    const E = w.EventSource;
    w.__sse = [];
    w.EventSource = class extends E {
      constructor(u: string | URL, o?: EventSourceInit) {
        super(u, o);
        const url = new URL(String(u), location.href).pathname;
        this.addEventListener("message", (e) => {
          try {
            w.__sse.push({
              url,
              ...JSON.parse((e as MessageEvent).data as string),
            });
          } catch {
            /* empty */
          }
        });
      }
    };
  }, latest);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  await signInPage(p, s!.stateDir, s!.base, url);
  return p;
}

const text = (p: Page, sel: string) =>
  p.$eval(sel, (e) => (e.textContent ?? "").replace(/\s+/g, " ").trim());

async function api(method: string, p: string, body?: unknown) {
  const r = await fetch(`${s!.base}${p}`, {
    method,
    headers: {
      ...denAuth(s!.stateDir),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return r.status;
}

type Ev = { type?: string; url?: string; exitCode?: number; text?: string };
const RUN = "/api/workspace/exec";

async function startService(p: Page, repo: string): Promise<void> {
  await p.waitForSelector("#ws-agents-count");
  await p.waitForFunction(
    () =>
      typeof (window as unknown as { runCmd?: unknown }).runCmd === "function",
  );
  await p.evaluate(
    (r) =>
      void (
        window as unknown as {
          runCmd: (a: string, r: string, s: string, c: string) => unknown;
        }
      ).runCmd(r, r, r, "up"),
    repo,
  );
}

const runEvents = async (p: Page): Promise<Ev[]> =>
  (await p.evaluate(() => (window as unknown as { __sse: Ev[] }).__sse)).filter(
    (m) => m.url === RUN,
  );

async function waitForEvent(p: Page, type: string): Promise<void> {
  await p.waitForFunction(
    ([t, run]) =>
      (window as unknown as { __sse: Ev[] }).__sse.some(
        (m) => m.url === run && m.type === t,
      ),
    [type, RUN],
  );
}

async function waitFor(cond: () => boolean, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe("LK-0: the admin password is asked for only when sudo needs it", () => {
  it("no Locked/Unlocked chip: the sudo chip is hidden while nothing waits", async () => {
    if (skip()) return;
    const p = await page("/?ws=north");
    await p.waitForSelector("#den-status");
    await p.waitForSelector("#den-lock", { state: "attached" });
    expect(await p.isHidden("#den-lock")).toBe(true);
    const chips = await text(p, ".den-chips");
    expect(chips).not.toMatch(/Locked|Unlocked/);
    if (SHOTS)
      await p.screenshot({ path: path.join(SHOTS, "lk0-no-chip.png") });
    await p.context().close();
  }, 60_000);

  it("a service with no elevated steps starts with no prompt", async () => {
    if (skip()) return;
    const p = await page("/?ws=north");
    await startService(p, "notes");
    await waitForEvent(p, "done");
    const evs = await runEvents(p);
    expect(evs.filter((m) => m.type === "label")).toEqual([
      { url: RUN, type: "label", text: "notes" },
    ]);
    expect(evs.filter((m) => m.type === "needs-sudo")).toEqual([]);
    expect(evs.find((m) => m.type === "done")).toMatchObject({ exitCode: 0 });
    expect(await p.$("#den-lock-pop")).toBeNull();
    expect(await p.isHidden("#den-lock")).toBe(true);
    await p.context().close();
  }, 60_000);

  it("a service whose up runs sudo: the prompt names the command, and after the password the action runs", async () => {
    if (skip()) return;
    const p = await page("/?ws=south");
    await startService(p, "blog");
    await waitForEvent(p, "needs-sudo");
    await p.waitForSelector("#den-lock-pop #den-lock-pw");
    expect(await text(p, "#den-lock-t")).toBe(
      `sudo touch ${s!.elevated} needs your admin password`,
    );
    expect(await p.isVisible("#den-lock")).toBe(true);
    expect(await text(p, "#den-lock")).toBe("🔑Admin password needed");
    expect(await p.evaluate(() => document.activeElement?.id)).toBe(
      "den-lock-pw",
    );
    const hit = await p.evaluate(() => {
      const r = document.getElementById("den-lock-pw")!.getBoundingClientRect();
      return document.elementFromPoint(r.x + 4, r.y + 4)?.id;
    });
    expect(hit).toBe("den-lock-pw");
    expect(fs.existsSync(s!.elevated)).toBe(false);
    if (SHOTS)
      await p.screenshot({ path: path.join(SHOTS, "lk0-needs-sudo.png") });
    await p.fill("#den-lock-pw", "not-it");
    await p.click("#den-lock-go");
    await p.waitForSelector("#den-lock-err:not([hidden])");
    expect(await text(p, "#den-lock-err")).toBe(enText("lock.wrong"));
    await p.fill("#den-lock-pw", PW);
    await p.press("#den-lock-pw", "Enter");
    await waitFor(() => fs.existsSync(s!.elevated));
    await p.waitForSelector("#den-lock-pop", { state: "detached" });
    expect(await p.isHidden("#den-lock")).toBe(true);
    await p.context().close();
  }, 60_000);

  it("Settings: Admin password is saved or not, with Forget", async () => {
    if (skip()) return;
    expect(await api("POST", "/api/sudo-password/forget", {})).toBe(200);
    const p = await page("/?settings=cli.sudo");
    const SAID = '[data-entry="cli.sudo"] [role="status"]';
    const FORGET = '[data-dn-action="cli.sudo|forget"]';
    const t = (k: string) =>
      p.evaluate(
        (key) =>
          (
            window as unknown as { denShell: { t: (k: string) => string } }
          ).denShell.t(key),
        k,
      );
    await p.waitForSelector(SAID, { state: "attached" });
    await p.waitForFunction(
      (sel) => document.querySelector(sel)?.textContent !== "",
      SAID,
    );
    expect(await text(p, SAID)).toBe(await t("set.ui.notSaved"));
    expect(await p.$(FORGET)).toBeNull();
    expect(await api("POST", "/api/sudo-password", { password: PW })).toBe(200);
    await p.reload();
    await openMore(p);
    await p.waitForSelector(FORGET);
    expect(await text(p, SAID)).toBe(await t("set.ui.savedMemory"));
    if (SHOTS)
      await p.screenshot({ path: path.join(SHOTS, "lk0-settings.png") });
    await p.click(FORGET);
    await p.waitForSelector(FORGET, { state: "detached" });
    await p.waitForSelector(SAID);
    expect(await text(p, SAID)).toBe(await t("set.ui.notSaved"));
    await p.context().close();
  }, 60_000);

  it("raised no page errors, and never printed the password", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
    expect(s!.log().includes(PW)).toBe(false);
  });
});
