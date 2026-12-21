import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  footerSaved,
  openPaneOf,
  pressFooterSave,
  settledPane,
} from "./helpers/settings-popup.js";
import { kitT } from "../../../packages/den-ui/src/strings.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
let latest = "";
const sid: Record<string, string> = {};
const errors: string[] = [];

async function projectMode(ws: string, mode: string | null): Promise<void> {
  const r = await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}/api/workspaces/${ws}/agent-modes`, {
      method: "POST",
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ mode }),
    }),
  );
  if (r.status !== 200) throw new Error(`agent-modes: ${r.status}`);
}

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
  expect(await s.settings({ agents_default_mode: "auto" })).toBe(200);
  await projectMode("north", "ask");
  fs.mkdirSync(path.join(s.stateDir, "personas"), { recursive: true });
  fs.writeFileSync(
    path.join(s.stateDir, "personas", "builder.md"),
    "---\nname: builder\n---\nYou build.\n",
  );
  host = await connectHost(sessionPaths(s.stateDir).socket);
  for (const [id, ws] of [
    ["lead", "north"],
    ["scout", "south"],
  ] as const) {
    const info = await host.start({
      name: `acme-${ws}:${id}`,
      cwd: s.wsDir(ws),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    sid[id] = info.ref.id;
    s.seed({
      id,
      persona: "builder",
      runtime: "den-claude",
      workspace: ws,
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-${ws}:${id}`,
    });
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [host, s],
  });
});

const skip = () => !browser;

async function open(url: string): Promise<Page> {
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
  await signInPage(p, s!.stateDir, s!.base, "/");
  await p.goto(`${s!.base}${url}`);
  if (url.startsWith("/settings")) await settledPane(p);
  return p;
}

const entry = (id: string) => `dialog[open] [data-entry="${id}"]`;
const DW = entry("agents.default_mode");
const DW_OVER = entry("agents.default_mode.overrides");
const PR = entry("workspace.agents_mode|mode");
const AGENTS = entry("workspace.agents_mode.agents");
const labelOf = (row: string) => `[id="${row}-l"]`;
const DW_L = labelOf("agents.default_mode");
const PR_L = labelOf("workspace.agents_mode|mode");
const agentRow = (id: string) =>
  `${AGENTS} li:has([data-dn-action="workspace.agents_mode|pick|${id}"])`;
const text = async (p: Page, sel: string) =>
  ((await p.textContent(sel)) ?? "").replace(/\s+/g, " ").trim();
const exactly = (p: Page, sel: string, words: string) =>
  p.locator(sel).getByText(words, { exact: true }).count();
const checked = (p: Page, sel: string) =>
  p.locator(`${sel} input[type="radio"]:checked`).getAttribute("value");
const optionLabel = (p: Page, sel: string, v: string) =>
  text(p, `${sel} input[value="${v}"] + span`);
async function choose(p: Page, sel: string, v: string): Promise<void> {
  const folded = p.locator(`${sel} select`);
  if (await folded.isVisible()) await folded.selectOption(v);
  else await p.locator(`${sel} input[value="${v}"]`).check();
}
const ORDER =
  "Which wins: an agent's own setting, then the project, then the Den-wide default, then its persona.";

describe("issue 268: the Den-wide default and a project's override say which is which", () => {
  it("the Den-wide row: its layer, the order, what is in effect, and 1 project overrides this, linked", async () => {
    if (skip()) return;
    const p = await open("/settings#agents.default_mode");
    await p.waitForSelector(DW_OVER);
    expect(await text(p, DW_L)).toBe(enText("set.agents.default_mode"));
    expect(await text(p, DW)).toContain(ORDER);
    expect(await checked(p, DW)).toBe("auto");
    expect(await exactly(p, DW, "In effect Den-wide: Auto mode")).toBe(1);
    expect(await text(p, DW_OVER)).toBe("1 project overrides this: north");
    expect(await openPaneOf(p).getAttribute("data-pane")).toBe("defaults");
    expect(
      await p.getAttribute(
        'dialog[open] a[data-pane="defaults"]',
        "aria-current",
      ),
    ).toBe("true");
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await p.click(`${DW_OVER} a`);
    await p.waitForSelector(PR);
    expect(new URL(p.url()).searchParams.get("project")).toBe("north");
    expect(await openPaneOf(p).getAttribute("data-pane")).toBe("agents");
    await p.context().close();
  }, 60_000);

  it("a project that follows: Following Den-wide, and a link to change it", async () => {
    if (skip()) return;
    const p = await open("/settings?project=south#workspace.agents_mode");
    await p.waitForSelector(agentRow("scout"));
    expect(await text(p, PR_L)).toBe(enText("set.workspace.agents_mode"));
    expect(await text(p, PR)).toContain(ORDER);
    expect(await exactly(p, PR, "Following Den-wide: Auto mode")).toBe(1);
    expect(await checked(p, PR)).toBe("none");
    expect(await optionLabel(p, PR, "none")).toBe("Use Den-wide");
    expect(await text(p, agentRow("scout"))).toContain(
      "scout: Auto, from the Den-wide default",
    );
    const dw = openPaneOf(p).getByRole("link", {
      name: "Change the Den-wide default",
    });
    expect(await dw.count()).toBe(1);
    await dw.click();
    await p.waitForSelector(DW);
    expect(await openPaneOf(p).getAttribute("data-pane")).toBe("defaults");
    await p.waitForFunction(
      (sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return !!r && r.top >= 0 && r.top < innerHeight / 2;
      },
      DW,
      { timeout: 5000 },
    );
    await p.context().close();
  }, 60_000);

  it("the Agents list says the same words for each agent's source", async () => {
    if (skip()) return;
    const row = (id: string) => `#agl .agr[data-id="${sid[id]}"]`;
    const p = await open("/agents");
    await p.waitForSelector(row("scout"));
    await p.waitForSelector(row("lead"));
    expect(await p.getAttribute(row("lead"), "data-tip-mode")).toBe("ask");
    expect(await p.getAttribute(row("lead"), "data-tip-source")).toBe(
      "project",
    );
    expect(await p.getAttribute(row("scout"), "data-tip-mode")).toBe("auto");
    expect(await p.getAttribute(row("scout"), "data-tip-source")).toBe(
      "install",
    );
    await p.context().close();
  }, 60_000);

  it("a project that overrides: Set for this project; Use Den-wide clears it", async () => {
    if (skip()) return;
    const p = await open("/settings?project=north#workspace.agents_mode");
    await p.waitForSelector(agentRow("lead"));
    expect(
      await exactly(
        p,
        PR,
        "Set for this project: Ask for everything (Den-wide is Auto mode)",
      ),
    ).toBe(1);
    expect(await text(p, agentRow("lead"))).toContain(
      "lead: Ask, from the project",
    );
    await choose(p, PR, "none");
    expect(
      ((await s!.settingsGet()) as { agents_mode_overrides?: unknown[] })
        .agents_mode_overrides,
    ).not.toEqual([]);
    await pressFooterSave(p);
    await footerSaved(p, kitT("en", "kit.dn.savedNow"));
    await p
      .locator(PR)
      .getByText("Following Den-wide: Auto mode", { exact: true })
      .waitFor({ state: "visible", timeout: 15_000 });
    expect(
      ((await s!.settingsGet()) as { agents_mode_overrides?: unknown })
        .agents_mode_overrides,
    ).toEqual([]);
    await p.goto(`${s!.base}/settings#agents.default_mode`);
    await settledPane(p);
    await p.waitForSelector(DW_OVER);
    expect(await text(p, DW_OVER)).toBe(enText("dwmode.overNone"));
    await p.context().close();
  }, 60_000);

  for (const [name, url, label] of [
    ["the Den-wide row", "/settings#agents.default_mode", DW_L],
    ["a project's row", "/settings?project=south#workspace.agents_mode", PR_L],
  ] as const)
    for (const width of [1280, 375])
      it(`a deep link to ${name} at ${width} px shows its label, below the bars`, async () => {
        if (skip()) return;
        const p = await open(url);
        await p.setViewportSize({ width, height: 900 });
        await p.goto(`${s!.base}${url}`);
        await settledPane(p);
        await p.waitForSelector(`dialog[open] ${label}`);
        await p
          .waitForFunction(
            (q) => {
              const box = document.querySelector(q)?.getBoundingClientRect();
              const head = document
                .getElementById("dn-settings-title")
                ?.parentElement?.getBoundingClientRect();
              return (
                !!box &&
                !!head &&
                box.top >= head.bottom &&
                box.bottom <= window.innerHeight
              );
            },
            `dialog[open] ${label}`,
            { timeout: 5_000 },
          )
          .catch(() => {});
        const r = await p.evaluate((q) => {
          const el = document.querySelector(q)!;
          const box = el.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + Math.min(20, box.width / 2),
            box.top + box.height / 2,
          );
          return {
            top: box.top,
            under:
              document
                .getElementById("dn-settings-title")
                ?.parentElement?.getBoundingClientRect().bottom ?? 0,
            hitsLabel: !!hit && el.contains(hit),
            inView: box.bottom <= window.innerHeight,
          };
        }, `dialog[open] ${label}`);
        expect(r.hitsLabel).toBe(true);
        expect(r.top).toBeGreaterThanOrEqual(r.under);
        expect(r.inView).toBe(true);
        await p.context().close();
      }, 60_000);

  it("raised no page errors", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
  });
});
