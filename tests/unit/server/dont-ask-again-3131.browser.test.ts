import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { asPerson } from "./helpers/as-person.js";
import { denAuth } from "./helpers/den-auth.js";
import { until } from "../helpers/find.js";
import { pressFooterSave } from "./helpers/settings-popup.js";
import { signInPage } from "./helpers/signed-in.js";

type Size = [string, number, number, "light" | "dark"];
const SIZES: Size[] = [
  ["1280-light", 1280, 800, "light"],
  ["1280-dark", 1280, 800, "dark"],
  ["390-light", 390, 800, "light"],
  ["390-dark", 390, 800, "dark"],
];
const SHOTS = process.env.SHOTS_3131;
const LATEST = /^## \[([0-9.]+)\]/m.exec(
  fs.readFileSync(path.join(process.cwd(), "CHANGELOG.md"), "utf8"),
)![1]!;
const ROW = "agents.approvals_writes.agent_create";
const ENTRY = "agents.approvals_writes|agent_create";
let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let token = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const r = await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}/api/workspaces/north/agents`, {
      method: "POST",
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ persona: "planner" }),
    }),
  );
  expect(r.status).toBe(200);
  token = actorTokenOf(s.made.at(-1)!.opts.env) ?? "";
  s.made.at(-1)!.emit("> ");
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

async function asAgent(body: Record<string, unknown>) {
  const r = await fetch(`${s!.base}/api/approvals`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ action: "agent_create", ...body }),
  });
  const reply = (await r.json()) as { state: string; id: string };
  if (!reply.state) console.log(r.status, JSON.stringify(reply));
  return reply;
}
const createArgs = { args: { persona: "planner", project: "north" } };

async function page(width: number, height: number, scheme: "light" | "dark") {
  const ctx = await browser!.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    hasTouch: width < 600,
    isMobile: width < 600,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((latest) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      localStorage.setItem(k, latest);
  }, LATEST);
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base);
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  return p;
}

async function setPolicy(p: Page) {
  await p.goto(`${s!.base}/?settings=defaults`);
  const ok = await p.evaluate(async () => {
    const csrf = document.cookie.match(/den_csrf=([^;]+)/)?.[1] ?? "";
    const r = await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-den-csrf": csrf },
      body: JSON.stringify({
        approvals_policy: "ask",
        approvals_writes: { agent_create: null },
      }),
    });
    return r.status;
  });
  expect(ok).toBe(200);
}

const post = (p: Page, url: string, body: Record<string, unknown>) =>
  p.evaluate(
    async ([to, sent]) => {
      const csrf = document.cookie.match(/den_csrf=([^;]+)/)?.[1] ?? "";
      const r = await fetch(to as string, {
        method: "POST",
        headers: { "content-type": "application/json", "x-den-csrf": csrf },
        body: sent as string,
      });
      return r.status;
    },
    [url, JSON.stringify(body)],
  );

const shot = async (p: Page, name: string) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

describe.each(SIZES)("issue 3131 at %s", (size, width, height, scheme) => {
  it("Allow, and don't ask again; the link opens the row; Ask brings it back", async () => {
    if (skip()) return;
    const p = await page(width, height, scheme);
    await setPolicy(p);
    await p.goto(`${s!.base}/`);
    expect((await asAgent(createArgs)).state).toBe("pending");
    await p.waitForSelector("#den-ap-dlg[open]", { timeout: 20_000 });
    await p.waitForSelector("#den-ap-next");
    await p.waitForSelector('#den-ap-why[data-why="all"]');
    await p.waitForSelector("#den-ap-covers b");
    await shot(p, `${size}-1-card`);
    await p.click("#den-ap-next");
    const link = p.locator('a[data-settings-row="agent_create"]');
    await link.waitFor({ timeout: 20_000 });
    expect(await link.getAttribute("href")).toBe(`/?settings=${ROW}`);
    await shot(p, `${size}-2-said`);
    expect((await asAgent(createArgs)).state).toBe("done");

    await link.click();
    const row = p.locator(`dialog#dn-settings[open] [data-entry="${ENTRY}"]`);
    await row.waitFor({ state: "visible", timeout: 20_000 });
    expect(await row.locator("input:checked").getAttribute("value")).toBe(
      "auto",
    );
    await shot(p, `${size}-3-row`);
    await row.locator('input[value="ask"]').check({ force: true });
    await shot(p, `${size}-4-row-not-saved`);
    await pressFooterSave(p);
    await until(
      "the row to be saved as ask",
      () =>
        p.evaluate(async (row) => {
          const r = await fetch("/api/settings");
          const body = (await r.json()) as {
            approvals_writes?: Record<string, string>;
          };
          return (
            !body.approvals_writes?.[row] ||
            body.approvals_writes[row] === "ask"
          );
        }, "agent_create"),
      { timeout: 20_000 },
    );
    expect((await asAgent(createArgs)).state).toBe("pending");
    await p.goto(`${s!.base}/`);
    await p.click("#den-ap-deny", { timeout: 20_000 });
    await p.locator("#den-ap-dlg").waitFor({ state: "hidden" });
    await p.context().close();
  }, 120_000);

  it("a project with its own setting says so, and its row can follow it again", async () => {
    if (skip()) return;
    const p = await page(width, height, scheme);
    await setPolicy(p);
    expect(
      await post(p, "/api/settings", {
        agents_limits: { max_concurrent: 50 },
      }),
    ).toBe(200);
    const own = (approvals_writes: Record<string, unknown>) =>
      post(p, "/api/workspaces/settings", {
        workspace: "north",
        approvals_policy: "ask",
        approvals_writes,
      });
    expect(await own({ agent_create: null })).toBe(200);
    await p.goto(`${s!.base}/`);
    expect((await asAgent(createArgs)).state).toBe("pending");
    await p.waitForSelector('#den-ap-covers[data-own="north"]', {
      timeout: 20_000,
    });
    await shot(p, `${size}-9-own-card`);
    await p.click("#den-ap-next");
    const link = p.locator('a[data-settings-row="agent_create"]');
    await link.waitFor({ timeout: 20_000 });
    expect(await link.getAttribute("href")).toContain("project=north");
    await shot(p, `${size}-10-own-said`);
    await link.click();
    const row = p.locator(
      'dialog#dn-settings[open] [data-entry="workspace.approvals_writes|agent_create"]',
    );
    await row.waitFor({ state: "visible", timeout: 20_000 });
    expect(await row.locator('input[type="radio"]').count()).toBe(2);
    await shot(p, `${size}-11-own-row`);
    await row.locator("[data-kind-follow]").click();
    expect(await row.locator("input:checked").getAttribute("value")).toBe(
      "ask",
    );
    expect(await row.locator('[data-kind-line="same"]').count()).toBe(1);
    expect(
      await row
        .locator("input:checked")
        .evaluate((n) => n === document.activeElement),
    ).toBe(true);
    const tag = await row.locator("[data-dn-tag]").textContent();
    const want = await p.evaluate(
      'import("/kit/strings.js").then((m) => m.kitT(document.documentElement.lang, "kit.dn.notSaved"))',
    );
    expect(tag).toBe(want);
    await shot(p, `${size}-12-own-follow`);
    await pressFooterSave(p);
    await until(
      "the project's row to follow all projects",
      () =>
        p.evaluate(async () => {
          const r = await fetch("/api/workspaces/settings?workspace=north");
          return !(await r.text()).includes('"agent_create":"auto"');
        }),
      { timeout: 20_000 },
    );
    expect((await asAgent(createArgs)).state).toBe("pending");
    await p.goto(`${s!.base}/`);
    await p.click("#den-ap-deny", { timeout: 20_000 });
    await p.locator("#den-ap-dlg").waitFor({ state: "hidden" });
    expect(
      await post(p, "/api/workspaces/settings", {
        workspace: "north",
        approvals_policy: null,
      }),
    ).toBe(200);
    await p.context().close();
  }, 120_000);

  it("following and then picking the row's own choice again keeps it", async () => {
    if (skip()) return;
    const p = await page(width, height, scheme);
    await setPolicy(p);
    const north = (body: Record<string, unknown>) =>
      post(p, "/api/workspaces/settings", { workspace: "north", ...body });
    expect(
      await north({
        approvals_policy: "ask",
        approvals_writes: { agent_create: "auto" },
      }),
    ).toBe(200);
    await p.goto(
      `${s!.base}/?settings=workspace.approvals_writes.agent_create&project=north`,
    );
    const row = p.locator(
      'dialog#dn-settings[open] [data-entry="workspace.approvals_writes|agent_create"]',
    );
    await row.waitFor({ state: "visible", timeout: 20_000 });
    await row.locator("[data-kind-follow]").click();
    await row.locator('input[value="auto"]').check({ force: true });
    await pressFooterSave(p);
    await p.waitForFunction(
      () => !document.querySelector("#dn-settings [data-dn-tag]"),
      undefined,
      { timeout: 20_000 },
    );
    const kept = await p.evaluate(async () => {
      const r = await fetch("/api/workspaces/settings?workspace=north");
      const body = (await r.json()) as {
        approvals_writes?: Record<string, string>;
      };
      return body.approvals_writes?.agent_create;
    });
    expect(kept).toBe("auto");
    expect(
      await north({
        approvals_policy: null,
        approvals_writes: { agent_create: null },
      }),
    ).toBe(200);
    await p.context().close();
  }, 120_000);

  it("a settings change names its group on the card", async () => {
    if (skip()) return;
    const p = await page(width, height, scheme);
    await setPolicy(p);
    expect(
      await post(p, "/api/settings", {
        approvals_settings: { look: "ask" },
      }),
    ).toBe(200);
    await p.goto(`${s!.base}/`);
    const asked = await asAgent({
      action: "setting_change",
      args: { key: "web.machine_name", value: `box-${size}`, reason: "a name" },
    });
    expect(asked.state).toBe("pending");
    await p.waitForSelector('#den-ap-covers[data-group="look"]', {
      timeout: 20_000,
    });
    await shot(p, `${size}-13-setting-card`);
    await p.click("#den-ap-deny");
    await p.context().close();
  }, 120_000);

  it("a widening ask has no such button and says why", async () => {
    if (skip()) return;
    const p = await page(width, height, scheme);
    await setPolicy(p);
    await p.goto(`${s!.base}/`);
    expect(
      (
        await asAgent({
          action: "approval_policy",
          args: { project: "north", approvals: { policy: "auto" } },
        })
      ).state,
    ).toBe("pending");
    await p.waitForSelector('#den-ap-why[data-why="always"]', {
      timeout: 20_000,
    });
    expect(await p.locator("#den-ap-next").count()).toBe(0);
    await shot(p, `${size}-5-always`);
    await p.click("#den-ap-deny");
    await p.context().close();
  }, 120_000);

  it("new versions set to Ask: the card and the rows say so, with no choice", async () => {
    if (skip()) return;
    const p = await page(width, height, scheme);
    await setPolicy(p);
    const setUpdate = (v: string) =>
      p.evaluate(async (value) => {
        const csrf = document.cookie.match(/den_csrf=([^;]+)/)?.[1] ?? "";
        const r = await fetch("/api/settings", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-den-csrf": csrf,
          },
          body: JSON.stringify({ server_agent_self_update: value }),
        });
        return r.status;
      }, v);
    expect(await setUpdate("ask")).toBe(200);
    await p.goto(`${s!.base}/`);
    const asked = await asAgent({
      action: "den_restart",
      args: { reason: "a new build" },
    });
    expect(asked.state).toBe("pending");
    await p.waitForSelector('#den-ap-why[data-why="self_update"]', {
      timeout: 20_000,
    });
    expect(await p.locator("#den-ap-next").count()).toBe(0);
    await shot(p, `${size}-7-update-card`);
    await p.click("#den-ap-deny");
    await p.locator("#den-ap-dlg").waitFor({ state: "hidden" });
    await p.goto(`${s!.base}/?settings=agents.approvals_writes.den_restart`);
    const row = p.locator(
      'dialog#dn-settings[open] [data-entry="agents.approvals_writes|den_restart"]',
    );
    await row.waitFor({ state: "visible", timeout: 20_000 });
    expect(await row.locator('input[type="radio"]').count()).toBe(0);
    expect(await row.locator("a[href]").getAttribute("href")).toBe(
      "/?settings=server.self_update",
    );
    await shot(p, `${size}-8-update-row`);
    expect(await setUpdate("auto")).toBe(200);
    await p.context().close();
  }, 120_000);

  it("Settings lists the kinds in folds, locked ones without a picker", async () => {
    if (skip()) return;
    const p = await page(width, height, scheme);
    await p.goto(
      `${s!.base}/?settings=agents.approvals_writes.approval_policy`,
    );
    const row = p.locator(
      'dialog#dn-settings[open] [data-entry="agents.approvals_writes|approval_policy"]',
    );
    await row.waitFor({ state: "visible", timeout: 20_000 });
    expect(await row.locator('input[type="radio"]').count()).toBe(0);
    expect(await row.locator("[data-kind-lock]").count()).toBe(1);
    const lock = (await row.locator("[data-kind-lock]").boundingBox())!;
    const why = (await row.locator("[data-kind-why]").boundingBox())!;
    expect(why.y).toBeGreaterThanOrEqual(lock.y + lock.height);
    expect(await row.locator("input").count()).toBe(0);
    await shot(p, `${size}-6-locked`);
    await p.context().close();
  }, 120_000);
});
