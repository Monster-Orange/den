import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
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
const URL_A = "https://mcp.tracker.example.test";
const URL_B = "https://mcp2.tracker.example.test/mcp";

interface Sent {
  method: string;
  name: string;
  body: unknown;
}

async function page(): Promise<{ p: Page; sent: Sent[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 375, height: 900 },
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
  p.on("pageerror", (e) => errors.push(e.message));
  const list = [
    { name: "tracker", url: URL_A },
    { name: "wiki", url: "https://wiki.example.test/mcp" },
  ];
  const sent: Sent[] = [];
  const view = () => ({ ok: true, project: "north", servers: list });
  await p.route("**/api/workspaces/*/mcp-servers**", (r) => {
    const req = r.request();
    const m = /\/mcp-servers(?:\/([^/?]+))?/.exec(req.url());
    const name = m?.[1] ? decodeURIComponent(m[1]) : "";
    if (name) {
      const body = req.method() === "POST" ? req.postDataJSON() : undefined;
      sent.push({ method: req.method(), name, body });
      const i = list.findIndex((x) => x.name === name);
      if (req.method() === "DELETE") list.splice(i, 1);
      else if ((body as { url?: string })?.url)
        list[i] = { name, url: (body as { url: string }).url };
    }
    return r.fulfill({
      contentType: "application/json",
      body: JSON.stringify(view()),
    });
  });
  await signInPage(p, s!.stateDir, s!.base, "/");
  const row = await openSettingRow(p, s!.base, "workspace.mcp_servers", {
    project: "north",
  });
  await row
    .locator('button[data-dn-action="workspace.mcp_servers|edit|tracker"]')
    .waitFor();
  return { p, sent };
}

const ROW = 'dialog[open] [data-entry="workspace.mcp_servers"]';
const FORM = (n: string) =>
  `dialog[open] form[data-entry="workspace.mcp_servers.edit.${n}"]`;
const BTN = (verb: string, n: string) =>
  `${ROW} button[data-dn-action="workspace.mcp_servers|${verb}|${n}"]`;
const rows = (p: Page) =>
  p.$$eval(`${ROW} li > div[title]`, (els) =>
    els.map((e) => (e.textContent ?? "").trim()),
  );

describe("issue 352: Settings › Project › Agents' extra MCP servers › Change, Remove", () => {
  it("Change: a new address is sent and shown; No bearer sends a null bearer", async () => {
    if (skip()) return;
    const { p, sent } = await page();
    expect(await rows(p)).toEqual([
      `tracker: ${URL_A}`,
      "wiki: https://wiki.example.test/mcp",
    ]);
    expect(await p.isVisible(FORM("tracker"))).toBe(false);
    await p.click(BTN("edit", "tracker"));
    const form = FORM("tracker");
    await p.waitForSelector(form);
    expect(await p.isVisible(form)).toBe(true);
    expect(await p.inputValue(`${form} input[name="url"]`)).toBe(URL_A);
    await p.fill(`${form} input[name="url"]`, URL_B);
    await p.click(`${form} button[type="submit"]`);
    await p.waitForFunction(
      ([sel, u]) =>
        [...document.querySelectorAll(`${sel} li > div[title]`)].some((e) =>
          (e.textContent ?? "").includes(u),
        ),
      [ROW, URL_B] as const,
    );
    expect(sent).toEqual([
      { method: "POST", name: "tracker", body: { url: URL_B } },
    ]);
    await p.click(BTN("edit", "wiki"));
    await p.waitForSelector(FORM("wiki"));
    await p.check(`${FORM("wiki")} input[name="nobearer"]`);
    await p.click(`${FORM("wiki")} button[type="submit"]`);
    await p.waitForSelector(FORM("wiki"), { state: "detached" });
    expect(sent[1]).toEqual({
      method: "POST",
      name: "wiki",
      body: { bearer: null },
    });
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("Remove asks first: Cancel sends nothing; Remove sends DELETE and the row goes", async () => {
    if (skip()) return;
    const { p, sent } = await page();
    await p.click(BTN("remove", "tracker"));
    await p.locator('dialog [data-dk="cancel"]').click();
    expect(sent).toEqual([]);
    await p.click(BTN("remove", "tracker"));
    await p.locator('dialog [data-dk="ok"]').click();
    await p.waitForSelector(BTN("remove", "tracker"), { state: "detached" });
    await p.waitForSelector(BTN("remove", "wiki"));
    expect(sent).toEqual([
      { method: "DELETE", name: "tracker", body: undefined },
    ]);
    expect(await rows(p)).toEqual(["wiki: https://wiki.example.test/mcp"]);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);
});
