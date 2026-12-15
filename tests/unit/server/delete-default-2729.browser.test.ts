import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
const shots = process.env.DEN_SHOTS_DIR;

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
    active: string[];
    focus?: string;
    workspaces: Record<string, unknown>;
  };
const writeProjects = (names: string[], focus: string) =>
  fs.writeFileSync(
    wsFile(),
    [
      `active: [${focus}]`,
      `focus: ${focus}`,
      "workspaces:",
      ...names.flatMap((n) => [`  ${n}:`, "    services: {}"]),
      "",
    ].join("\n"),
  );

async function open(url: string, width = 1280, scheme = "light") {
  const ctx = await browser!.newContext({
    reducedMotion: "reduce",
    viewport: { width, height: width < 600 ? 844 : 800 },
    colorScheme: scheme as "light" | "dark",
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, url);
  await p.waitForFunction(() =>
    Boolean((window as never as { denShell?: unknown }).denShell),
  );
  return p;
}

const shoot = async (p: Page, name: string) => {
  if (!shots) return;
  for (const scheme of ["light", "dark"] as const) {
    await p.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const [device, width, height] of [
      ["laptop", 1280, 800],
      ["phone", 390, 844],
    ] as const) {
      await p.setViewportSize({ width, height });
      await p.screenshot({
        path: path.join(shots, `${name}-${device}-${scheme}.png`),
      });
    }
  }
  await p.setViewportSize({ width: 1280, height: 800 });
};

const keepFolder = async (p: Page) => {
  await p.click('dialog[data-dk-kind="confirm"][open] button[value="cancel"]');
  await p.waitForURL(/settings=projects/);
};

describe("2729: deleting default from Settings", () => {
  it("asks for the new CLI default, first other one preselected, and uses it", async () => {
    if (!browser) return;
    writeProjects(["default", "work", "side"], "default");
    const p = await open("/settings?project=default#workspace");
    await p.click('[data-dn-action="delete"]');
    const pick = p.locator("#pd-cli");
    expect(await pick.inputValue()).toBe("work");
    expect(
      await pick
        .locator("option")
        .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)),
    ).toEqual(["work", "side"]);
    const dlg = p.locator("#pd-dlg");
    expect(await dlg.locator("h2").textContent()).toContain("“default”");
    expect(
      await dlg.locator('[data-what="empty"]').textContent(),
    ).not.toContain("default");
    await shoot(p, "dialog");
    await pick.selectOption("side");
    await p.click('#pd-dlg button[value="ok"]');
    await p.locator("#pd-dlg").waitFor({ state: "detached" });
    await keepFolder(p);
    const file = onDisk();
    expect(Object.keys(file.workspaces)).toEqual(["work", "side"]);
    expect(file.focus).toBe("side");
    await p.context().close();
  }, 60_000);

  it("never preselects a turned-off default while another project exists", async () => {
    if (!browser) return;
    writeProjects(["default", "work", "side"], "work");
    const p = await open("/settings?project=work#workspace");
    await p.click('[data-dn-action="delete"]');
    const pick = p.locator("#pd-cli");
    expect(await pick.inputValue()).toBe("side");
    expect(
      await pick
        .locator("option")
        .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)),
    ).toEqual(["side", "default"]);
    await p.click('#pd-dlg button[value="cancel"]');
    writeProjects(["default", "work"], "work");
    await p.reload();
    await p.click('[data-dn-action="delete"]');
    await p.waitForSelector("#pd-dlg");
    expect(await p.locator("#pd-cli").count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("a project that is not the CLI default asks nothing extra", async () => {
    if (!browser) return;
    writeProjects(["default", "work"], "work");
    const p = await open("/settings?project=default#workspace");
    await p.click('[data-dn-action="delete"]');
    await p.waitForSelector('dialog[data-dk-kind="confirm"][open]');
    expect(await p.locator("#pd-cli").count()).toBe(0);
    await p.click('dialog[data-dk-kind="confirm"][open] button[value="ok"]');
    await keepFolder(p);
    expect(Object.keys(onDisk().workspaces)).toEqual(["work"]);
    await p.context().close();
  }, 60_000);

  it("the only project can be deleted; the page shows no project, not default", async () => {
    if (!browser) return;
    writeProjects(["default"], "default");
    const p = await open("/settings?project=default#workspace");
    await p.click('[data-dn-action="delete"]');
    await p.waitForSelector('dialog[data-dk-kind="confirm"][open]');
    expect(await p.locator("#pd-cli").count()).toBe(0);
    await p.click('dialog[data-dk-kind="confirm"][open] button[value="ok"]');
    await keepFolder(p);
    expect(onDisk().workspaces).toEqual({});
    await p.goto(`${s!.base}/`);
    await p.waitForSelector("#sa-new-project");
    await p.waitForSelector('[data-note="starting"]', { state: "detached" });
    await p.waitForSelector("#ws-pill");
    expect(await p.locator("#ws-pill").textContent()).not.toContain("default");
    expect(await p.locator('[data-name="default"]').count()).toBe(0);
    await shoot(p, "no-projects");
    expect(onDisk().workspaces).toEqual({});
    await p.click("#sa-new-project");
    const none = p.locator('[data-empty="no-projects"]');
    await none.waitFor();
    for (const width of [390, 1280]) {
      await p.setViewportSize({ width, height: width < 600 ? 844 : 800 });
      expect(await none.locator("input").isVisible()).toBe(true);
      expect(await p.locator("[data-new-ws]").isVisible()).toBe(false);
    }
    await shoot(p, "new-project-form");
    await none.locator("input").fill("first");
    await none.locator("input").press("Enter");
    await none.waitFor({ state: "detached" });
    expect(Object.keys(onDisk().workspaces)).toEqual(["first"]);
    expect(await p.locator("[data-new-ws]").isVisible()).toBe(true);
    await p.context().close();
  }, 60_000);

  it("creating the first other project says default was turned off, with a working Undo", async () => {
    if (!browser) return;
    writeProjects(["default"], "default");
    const p = await open("/local-dev");
    await p.waitForSelector('[data-name="default"]', { state: "attached" });
    const top = p.locator("#ws-pill");
    await p.waitForFunction(() =>
      document.getElementById("ws-pill")?.textContent?.includes("default"),
    );
    await p.fill("#new-ws-name", "work");
    await p.press("#new-ws-name", "Enter");
    const toast = p.locator('[data-toast="action"]');
    await toast.waitFor();
    await p.waitForFunction(() =>
      document.getElementById("ws-pill")?.textContent?.includes("work"),
    );
    expect(await top.getByText("work", { exact: true }).count()).toBe(1);
    expect(await top.locator("[data-crumb-tag]").count()).toBe(1);
    expect(onDisk().active).toEqual(["work"]);
    await p.waitForSelector("#ws-agents-count:not([hidden])");
    expect(
      await p.evaluate(() => {
        const el = document.getElementById("ws-agents-count")!;
        el.hidden = true;
        const shown = getComputedStyle(el).display;
        el.hidden = false;
        return shown;
      }),
    ).toBe("none");
    for (const width of [1280, 390]) {
      await p.setViewportSize({ width, height: width < 600 ? 844 : 800 });
      await p.waitForFunction(() => {
        const a = document
          .querySelector('[data-toast="action"]')!
          .getBoundingClientRect();
        const b = document
          .getElementById("agent-start-open")!
          .getBoundingClientRect();
        return a.bottom <= b.top || a.top >= b.bottom;
      });
    }
    await p.setViewportSize({ width: 1280, height: 800 });
    await shoot(p, "notice");
    await Promise.all([
      p.waitForEvent("load"),
      toast.locator("[data-toast-btn]").click(),
    ]);
    await p.waitForFunction(() =>
      document.getElementById("ws-pill")?.textContent?.includes("default"),
    );
    expect(onDisk().active).toContain("default");
    expect(onDisk().focus).toBe("default");
    await p.context().close();
  }, 90_000);
});
