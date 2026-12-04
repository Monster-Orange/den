import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page, Route } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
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
const STAR = { id: "proj_star1", slug: "north-star", name: "North Star" };
const ROW = 'dialog[open] [data-entry="workspace.name"]';
const STATUS = `${ROW} [role="status"]`;
const ASK = 'dialog[open] form[data-entry="workspace.name.ask"]';
const NEW = `${ASK} input[name="name"]`;
const ACT = (verb: string) =>
  `${ROW} button[data-dn-action="workspace.name|${verb}"]`;
const nameShown = async (p: Page) => {
  const said = (await p.textContent(STATUS)) ?? "";
  return said.slice(0, said.indexOf(" · "));
};

async function page(
  extra: Record<string, (r: Route) => unknown> = {},
  pending: () => unknown = () => null,
): Promise<Page> {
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
  await p.route("**/api/workspaces", async (r) => {
    const res = await r.fetch();
    const b = (await res.json()) as {
      workspaces: Record<string, Record<string, unknown>>;
    };
    if (b.workspaces?.north) {
      b.workspaces.north.hub_project = STAR;
      const w = pending();
      if (w) b.workspaces.north.hub_rename = w;
    }
    return r.fulfill({ response: res, body: JSON.stringify(b) });
  });
  for (const [glob, h] of Object.entries(extra))
    await p.route(glob, (r) => h(r) as Promise<void>);
  await signInPage(p, s!.stateDir, s!.base, "/");
  const row = await openSettingRow(p, s!.base, "workspace.name", {
    project: "north",
  });
  await row.locator('[role="status"]').waitFor();
  return p;
}

const json = (r: Route, body: unknown) =>
  r.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

describe("Settings › Project setup › Name, Hub not reachable (A6)", () => {
  it("the last name, how old, Try again; Hub answering takes the line away", async () => {
    if (skip()) return;
    const okAt = new Date(Date.now() - 12 * 60_000).toISOString();
    let up = false;
    let posts = 0;
    const p = await page({
      "**/api/hub/names-check": (r) => {
        if (r.request().method() === "POST") {
          posts++;
          up = true;
        }
        return json(
          r,
          up
            ? { ok: true, okAt: new Date().toISOString(), failAt: okAt }
            : { ok: true, okAt, failAt: new Date().toISOString() },
        );
      },
    });
    await p.waitForSelector(ACT("retry"));
    expect(await nameShown(p)).toBe("North Star");
    expect(await p.textContent(STATUS)).toContain(
      "Hub can't be reached. Showing the last name Den got from Hub (checked 12 min ago).",
    );
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.click(ACT("retry"));
    await p.waitForSelector(ACT("retry"), { state: "detached" });
    expect(posts).toBe(1);
    expect(errors).toEqual([]);
    await p.unrouteAll({ behavior: "ignoreErrors" });
    await p.context().close();
  }, 60_000);

  it("Rename asks Hub; the row then says it waits there, the name unchanged", async () => {
    if (skip()) return;
    const posts: unknown[] = [];
    let waiting: unknown = null;
    const held = "https://hub.example.test/acme/held/held_1";
    const p = await page(
      {
        "**/api/hub/names-check": (r) =>
          json(r, { ok: true, okAt: new Date().toISOString() }),
        "**/api/workspaces/north/hub-rename": (r) => {
          posts.push(r.request().postDataJSON());
          waiting = {
            to: "Polaris",
            held: "held_1",
            url: held,
            askedAt: new Date().toISOString(),
          };
          return json(r, { ok: true, project: "north", pending: waiting });
        },
      },
      () => waiting,
    );
    await p.click(ACT("rename"));
    await p.waitForSelector(NEW);
    const forNew = `${ASK} label[for="${await p.getAttribute(NEW, "id")}"]`;
    expect(await p.textContent(forNew)).toBe(enText("pname.newName"));
    expect(await p.textContent(`${forNew} + span`)).toBe(
      enText("pname.askHelp"),
    );
    await p.click(`${ASK} button[data-dn-action="workspace.name|cancel"]`);
    await p.waitForSelector(NEW, { state: "detached" });
    expect(await p.$(NEW)).toBeNull();
    expect(posts).toEqual([]);
    await p.click(ACT("rename"));
    await p.fill(NEW, "Polaris");
    await p.click(`${ASK} button[type="submit"]`);
    await p.waitForSelector(`${ROW} a[href="${held}"]`);
    expect(posts).toEqual([{ name: "Polaris" }]);
    expect(await p.textContent(STATUS)).toContain(
      "Rename to “Polaris” is waiting for a decision in Hub.",
    );
    expect(await p.getAttribute(`${ROW} a[href^="https://"]`, "href")).toBe(
      held,
    );
    expect(await nameShown(p)).toBe("North Star");
    expect(await p.isDisabled(ACT("rename"))).toBe(true);
    expect(await p.$(`${ROW} :text("Withdraw")`)).toBeNull();
    expect(await fits(p)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
    await p.unrouteAll({ behavior: "ignoreErrors" });
    await p.context().close();
  }, 60_000);

  it("Hub refuses the rename: its words inline, the name as it was", async () => {
    if (skip()) return;
    const p = await page({
      "**/api/hub/names-check": (r) =>
        json(r, { ok: true, okAt: new Date().toISOString() }),
      "**/api/workspaces/north/hub-rename": (r) =>
        r.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            ok: false,
            error: "Hub could not be reached: ECONNREFUSED",
          }),
        }),
    });
    await p.click(ACT("rename"));
    await p.fill(NEW, "Polaris");
    await p.click(`${ASK} button[type="submit"]`);
    const askErr = `${ASK} [role="alert"]:not([hidden])`;
    await p.waitForSelector(askErr);
    expect(await p.textContent(askErr)).toContain("Hub could not be reached");
    expect(await nameShown(p)).toBe("North Star");
    expect(await p.$(`${ROW} a[href^="https://"]`)).toBeNull();
    await p.unrouteAll({ behavior: "ignoreErrors" });
    await p.context().close();
  }, 60_000);
});
