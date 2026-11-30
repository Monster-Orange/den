import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page, Route } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
const ERR = "e1339-store-unwritten";

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["firefox", "webkit"].includes(process.env.DEN_HELPERS_BROWSER ?? "")
        ? process.env.DEN_HELPERS_BROWSER
        : "chromium"
    ) as "chromium" | "firefox" | "webkit";
    browser = await launchBrowser(pw[engine]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

function seed(read = false): void {
  const st = new NotificationStore(s!.stateDir);
  st.remove(() => true);
  for (const name of ["asker", "brief", "third"])
    st.add({
      kind: "waiting",
      subject: `agent:${name}`,
      scope: "workspace/north",
      text: `${name}: ready?`,
      link: `/agents?project=north&agent=${name}`,
      source: "hub",
    });
  if (read)
    for (const name of ["shipper", "other"]) {
      const n = st.add({
        kind: "waiting",
        subject: `agent:${name}`,
        scope: "workspace/north",
        text: `${name}: done?`,
        source: "hub",
      });
      st.markRead({ id: n!.id });
    }
}

const ROWS = '#den-bell-pop [data-kind="waiting"][data-id]';
const UNREAD = `${ROWS}[data-read="false"]`;
const count = (p: Page, sel: string) => p.locator(sel).count();
const until = (p: Page, sel: string, n: number) =>
  p.waitForFunction(
    ([q, k]) => document.querySelectorAll(q as string).length === k,
    [sel, n] as const,
  );
const HELD =
  "import(performance.getEntriesByType('resource').map((e) => e.name)" +
  ".find((u) => /\\/kit\\/busy\\.js(\\?|$)/.test(u)))" +
  ".then((m) => m.heldCount())";
const held = (p: Page) => p.evaluate<number>(HELD);
async function noneHeld(p: Page): Promise<void> {
  const last = await p.evaluate<number>(
    `(async () => { const end = Date.now() + 5000; let n = await ${HELD};` +
      ` while (n !== 0 && Date.now() < end) {` +
      ` await new Promise((r) => setTimeout(r, 50)); n = await ${HELD}; }` +
      ` return n; })()`,
  );
  expect(last).toBe(0);
}
const words = (p: Page, key: string) =>
  p.evaluate(
    (k) =>
      (
        window as unknown as { denShell: { t: (k: string) => string } }
      ).denShell.t(k),
    key,
  );

async function press(
  p: Page,
  what: "all" | "clear",
  asked: () => boolean,
): Promise<string> {
  await p.locator(`#den-bell-pop [data-bell="${what}"]`).click();
  return (
    p
      .locator(
        `#den-bell-pop [data-bell="${what}"][aria-busy="true"][aria-disabled="true"]:not([disabled])`,
      )
      .waitFor({ timeout: 5_000 })
      .then(() => "busy")
      .catch(() => (asked() ? "POST asked, button not busy" : "no POST"))
  );
}

async function open(
  path: "read" | "clear",
  rows: number,
): Promise<{
  p: Page;
  release: (ok: boolean) => Promise<void>;
  asked: () => boolean;
}> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, latest);
  const p = await ctx.newPage();
  let held: Route | null = null;
  let got: () => void = () => {};
  let came = false;
  const arrived = new Promise<void>((r) => (got = r));
  await p.route(`**/api/notifications/${path}`, (r) => {
    held = r;
    came = true;
    got();
  });
  await signInPage(p, s!.stateDir, s!.base, "/services");
  await p.waitForSelector("#den-bell");
  await p.locator("#den-bell").click();
  await until(p, ROWS, rows);
  return {
    p,
    asked: () => came,
    release: async (ok) => {
      await arrived;
      if (ok) await held!.continue();
      else
        await held!.fulfill({ status: 500, json: { ok: false, error: ERR } });
    },
  };
}

describe("Mark all read (issue 1339)", () => {
  it("busy in the button and the rows read before the POST answers; back after", async () => {
    if (skip()) return;
    seed();
    const { p, release, asked } = await open("read", 3);
    expect(await count(p, UNREAD)).toBe(3);
    const btn = p.locator('#den-bell-pop [data-bell="all"]');
    expect(await press(p, "all", asked)).toBe("busy");
    await btn.locator('[aria-hidden="true"]').waitFor();
    expect(await held(p)).toBe(1);
    expect((await btn.textContent())?.trim()).toBe(
      await words(p, "bell.markAll"),
    );
    expect(await count(p, UNREAD)).toBe(0);
    expect(await count(p, ROWS)).toBe(3);
    await release(true);
    await btn.waitFor({ state: "detached" });
    await noneHeld(p);
    expect(await count(p, UNREAD)).toBe(0);
    expect(
      new NotificationStore(s!.stateDir).list().filter((n) => !n.read).length,
    ).toBe(0);
    await p.context().close();
  }, 60_000);

  it("a failed POST puts the rows back unread, with an error toast", async () => {
    if (skip()) return;
    seed();
    const { p, release, asked } = await open("read", 3);
    const btn = p.locator('#den-bell-pop [data-bell="all"]');
    expect(await press(p, "all", asked)).toBe("busy");
    expect(await count(p, UNREAD)).toBe(0);
    await release(false);
    const alert = p.getByRole("alert").filter({ hasText: ERR });
    await alert.waitFor();
    await until(p, UNREAD, 3);
    expect(await btn.isDisabled()).toBe(false);
    expect(await btn.getAttribute("aria-busy")).toBeNull();
    expect(await btn.getAttribute("aria-disabled")).toBeNull();
    expect((await btn.textContent())?.trim()).toBe(
      await words(p, "bell.markAll"),
    );
    await noneHeld(p);
    await p.context().close();
  }, 60_000);
});

describe("a repaint while the POST waits (issue 1524)", () => {
  it.each(["all", "clear"] as const)(
    "%s: the pressed button stays held, dots and all, until the answer",
    async (what) => {
      if (skip()) return;
      seed(what === "clear");
      const { p, release, asked } = await open(
        what === "all" ? "read" : "clear",
        what === "all" ? 3 : 5,
      );
      expect(await press(p, what, asked)).toBe("busy");
      await p.evaluate(() =>
        window.dispatchEvent(new Event("den:project-colours-shown")),
      );
      const btn = p.locator(`#den-bell-pop [data-bell="${what}"]`);
      expect({
        busy: await btn.getAttribute("aria-busy"),
        off: await btn.getAttribute("aria-disabled"),
        disabled: await btn.evaluate((b) => (b as HTMLButtonElement).disabled),
        dots: await btn.locator('[aria-hidden="true"]').count(),
        held: await held(p),
      }).toEqual({
        busy: "true",
        off: "true",
        disabled: false,
        dots: 1,
        held: 1,
      });
      await release(true);
      await noneHeld(p);
      await p.context().close();
    },
    60_000,
  );
});

describe("Clear read (issue 1339)", () => {
  it("busy in the button and the read rows gone before the POST answers", async () => {
    if (skip()) return;
    seed(true);
    const { p, release, asked } = await open("clear", 5);
    const btn = p.locator('#den-bell-pop [data-bell="clear"]');
    expect(await press(p, "clear", asked)).toBe("busy");
    await btn.locator('[aria-hidden="true"]').waitFor();
    expect(await held(p)).toBe(1);
    expect((await btn.textContent())?.trim()).toBe(
      await words(p, "bell.clearRead"),
    );
    expect(await count(p, ROWS)).toBe(3);
    await release(true);
    await btn.waitFor({ state: "detached" });
    await noneHeld(p);
    expect(new NotificationStore(s!.stateDir).list().length).toBe(3);
    await p.context().close();
  }, 60_000);

  it("a failed POST puts the read rows back, with an error toast", async () => {
    if (skip()) return;
    seed(true);
    const { p, release, asked } = await open("clear", 5);
    expect(await press(p, "clear", asked)).toBe("busy");
    expect(await count(p, ROWS)).toBe(3);
    await release(false);
    await p.getByRole("alert").filter({ hasText: ERR }).waitFor();
    await until(p, ROWS, 5);
    await noneHeld(p);
    await p.context().close();
  }, 60_000);
});
