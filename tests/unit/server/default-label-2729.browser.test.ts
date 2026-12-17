import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { parse as parseYaml, stringify } from "yaml";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { enCatalog } from "./helpers/en-catalog.js";
import { pressFooterSave } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
const shots = process.env.DEN_SHOTS_DIR;
const catalog = enCatalog();

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const wsFile = () =>
  path.join(s!.tmp, "dist", "config", "local", "workspaces.yml");
const onDisk = () =>
  parseYaml(fs.readFileSync(wsFile(), "utf-8")) as {
    focus?: string;
    workspaces: Record<string, { name?: string }>;
  };
const write = (data: unknown) => fs.writeFileSync(wsFile(), stringify(data));
const two = () =>
  write({
    active: ["web", "shop"],
    focus: "web",
    workspaces: { web: { services: {} }, shop: { services: {} } },
  });
const old = (def: object) =>
  write({
    active: ["default", "shop"],
    focus: "default",
    workspaces: { default: def, shop: { services: {} } },
  });
const held = { services: { notes: { mode: "managed", branch: "main" } } };

async function open(url: string) {
  const ctx = await browser!.newContext({
    reducedMotion: "reduce",
    viewport: { width: 1280, height: 800 },
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, url);
  await p.waitForFunction(() =>
    Boolean((window as never as { denShell?: unknown }).denShell),
  );
  return p;
}

const shoot = async (p: Page, name: string, again?: () => Promise<void>) => {
  if (!shots) return;
  for (const scheme of ["light", "dark"] as const) {
    await p.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const [device, width, height] of [
      ["laptop", 1280, 800],
      ["phone", 390, 844],
    ] as const) {
      await p.setViewportSize({ width, height });
      await again?.();
      await p.screenshot({
        path: path.join(shots, `${name}-${device}-${scheme}.png`),
      });
    }
  }
  await p.setViewportSize({ width: 1280, height: 800 });
};

describe("2729: the default is a tag after a real project's name", () => {
  it("marks only the default in the Projects list and its header", async () => {
    if (!browser) return;
    two();
    const p = await open("/local-dev?project=web");
    await p.waitForSelector('[data-name="web"] [data-default]');
    expect(await p.locator('[data-name="shop"] [data-default]').count()).toBe(
      0,
    );
    await p.waitForSelector("#content [data-default]");
    await shoot(p, "projects-list");
    await p.click("#ws-pill");
    const menu = p.locator('[role="menu"]:visible');
    await menu.waitFor();
    const texts = await menu.innerText();
    expect(texts.match(/\(default\)/g)).toHaveLength(1);
    await shoot(p, "top-bar-menu", async () => {
      if (!(await p.locator("#ws-pill").isVisible())) return;
      if (!(await menu.isVisible())) await p.click("#ws-pill");
      await menu.waitFor();
    });
    await p.context().close();
  }, 60_000);

  it("Settings › All projects changes the default project by name", async () => {
    if (!browser) return;
    two();
    const p = await open("/settings?settings=projects");
    const pick = p.locator('select[id="projects.default|use-i"]');
    await pick.waitFor();
    expect(await pick.inputValue()).toBe("web");
    await p.waitForFunction(
      (tag) => document.body.innerText.includes(`web ${tag}`),
      catalog["ws.defaultTag"],
    );
    await pick.scrollIntoViewIfNeeded();
    await shoot(p, "settings-default-project");
    await Promise.all([
      p.waitForResponse((r) => r.request().method() === "POST"),
      pick.selectOption("shop").then(() => pressFooterSave(p)),
    ]);
    await p.reload();
    await pick.waitFor();
    expect(await pick.inputValue()).toBe("shop");
    expect(onDisk().focus).toBe("shop");
    await p.context().close();
  }, 60_000);

  it("with no projects Settings shows none", async () => {
    if (!browser) return;
    write({ active: [], workspaces: {} });
    const p = await open("/settings?settings=projects");
    const pick = p.locator('select[id="projects.default|use-i"]');
    await pick.waitFor();
    expect(await pick.inputValue()).toBe("");
    expect(await pick.isDisabled()).toBe(true);
    await p.context().close();
  }, 60_000);
});

describe("2729: an old install's default project in the browser", () => {
  it("says an empty one was removed, with a working Undo", async () => {
    if (!browser) return;
    old({ services: {} });
    const p = await open("/local-dev");
    const toast = p.locator('[data-toast="action"]');
    await toast.waitFor();
    expect(Object.keys(onDisk().workspaces)).toEqual(["shop"]);
    await shoot(p, "removed-notice");
    await Promise.all([
      p.waitForEvent("load"),
      toast.locator("[data-toast-btn]").click(),
    ]);
    await p.waitForSelector('[data-name="default"]', { state: "attached" });
    await p.context().close();
  }, 60_000);

  it("asks once to rename one that holds something, suggesting a name", async () => {
    if (!browser) return;
    old(held);
    const p = await open("/local-dev");
    const dlg = p.locator("#ld-dlg");
    await dlg.waitFor();
    expect(await dlg.locator("#ld-name").inputValue()).not.toBe("default");
    await shoot(p, "rename-question");
    await dlg.locator("#ld-name").fill("Storefront");
    await Promise.all([
      p.waitForEvent("load"),
      dlg.locator('button[value="ok"]').click(),
    ]);
    expect(onDisk().workspaces.default.name).toBe("Storefront");
    await p.waitForSelector('[data-name="default"] [data-default]');
    expect(await p.locator("#ld-dlg").count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("Keep as is never asks again", async () => {
    if (!browser) return;
    old(held);
    const p = await open("/local-dev");
    await p.locator('#ld-dlg button[value="cancel"]').click();
    await p.waitForSelector("#ld-dlg", { state: "detached" });
    await p.reload();
    await p.waitForSelector('[data-name="default"]', { state: "attached" });
    await p.waitForSelector("#content [data-default]");
    expect(await p.locator("#ld-dlg").count()).toBe(0);
    expect(onDisk().workspaces.default.name).toBeUndefined();
    await p.context().close();
  }, 60_000);
});
