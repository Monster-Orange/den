import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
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
const ROW = '#den-bell-pop [data-kind="waiting"][data-id]';
const LINK = "agent=asker";

async function open(): Promise<Page> {
  const st = new NotificationStore(s!.stateDir);
  st.remove(() => true);
  st.add({
    kind: "waiting",
    subject: "agent:asker",
    scope: "workspace/north",
    text: "asker: ready?",
    link: `/agents?project=north&${LINK}`,
    source: "hub",
  });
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
  await signInPage(p, s!.stateDir, s!.base, "/services");
  await p.waitForSelector("#den-bell");
  await p.locator("#den-bell").click();
  await p.locator(ROW).first().waitFor();
  return p;
}

const EDGE = { x: 3, y: 3 };

describe("a bell row opens like a link (issue 3004)", () => {
  it("a ⌘/Ctrl-click on the row, off its inner controls, opens a new tab and leaves this page", async () => {
    if (skip()) return;
    const p = await open();
    const before = p.url();
    const tab = p.context().waitForEvent("page", { timeout: 5_000 });
    await p
      .locator(ROW)
      .first()
      .click({ modifiers: ["ControlOrMeta"], position: EDGE });
    const opened = await tab;
    await opened.waitForURL(new RegExp(LINK));
    expect(p.url()).toBe(before);
    await p.context().close();
  }, 60_000);

  it("a ⌘/Ctrl-click on the row's own link opens a new tab", async () => {
    if (skip()) return;
    const p = await open();
    const tab = p.context().waitForEvent("page", { timeout: 5_000 });
    await p
      .locator(`${ROW} a[data-bell="open"]`)
      .first()
      .click({ modifiers: ["ControlOrMeta"] });
    await (await tab).waitForURL(new RegExp(LINK));
    await p.context().close();
  }, 60_000);
});
