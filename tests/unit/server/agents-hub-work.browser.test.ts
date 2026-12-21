import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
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
  s.seed({
    id: "hub-one",
    persona: "planner",
    workspace: "north",
    stoppedAt: "2026-11-12T10:00:00.000Z",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

async function open(work: Record<string, unknown>): Promise<Page> {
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
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const b = (await res.json()) as { sessions?: { agent?: string }[] };
    for (const row of b.sessions ?? [])
      if (row.agent === "hub-one")
        (row as Record<string, unknown>).hubWork = work;
    await r.fulfill({ response: res, json: b });
  });
  await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
  await p.waitForSelector("#agl:not([aria-busy]) .agr", {
    state: "attached",
    timeout: 20_000,
  });
  const group = p.locator("#agl details[data-stopped]");
  if ((await group.count()) && (await group.getAttribute("open")) === null)
    await group.locator("summary").click();
  return p;
}

const line = '.agst[data-agent="hub-one"] [data-hubwork]';

describe("0.4.40: Hub comments on the agent's card", () => {
  it("queued: how many wait, and the artifact, linked", async () => {
    if (skip()) return;
    const p = await open({
      working: 0,
      queued: 2,
      artifact: "Pricing page",
      url: "https://hub.example.test/a/doc#th_1",
    });
    await p.waitForSelector(line);
    expect(await p.getAttribute(line, "data-hubwork")).toBe("queued");
    expect((await p.textContent(line))?.trim()).toBe(
      "2 Hub comments wait for it · Pricing page",
    );
    expect(await p.getAttribute(`${line} a`, "href")).toBe(
      "https://hub.example.test/a/doc#th_1",
    );
    expect(await p.getAttribute(`${line} a`, "rel")).toContain("noopener");
    await p.context().close();
  }, 60_000);

  it("working on one: singular; a link that isn't http(s) isn't a link", async () => {
    if (skip()) return;
    const p = await open({
      working: 1,
      queued: 0,
      artifact: "Pricing page",
      url: "javascript:alert(1)",
    });
    await p.waitForSelector(line);
    expect((await p.textContent(line))?.trim()).toBe(
      "Working on 1 Hub comment · Pricing page",
    );
    expect(await p.$(`${line} a`)).toBeNull();
    await p.context().close();
  }, 60_000);

  it("issue 664: held because it isn't at its prompt: the line says why", async () => {
    if (skip()) return;
    const p = await open({
      working: 0,
      queued: 1,
      artifact: "Pricing page",
      held: "not_at_prompt",
    });
    await p.waitForSelector(line);
    expect((await p.textContent(line))?.trim()).toBe(
      "1 Hub comment waits for it · Pricing page · Waiting: the agent isn't at its prompt",
    );
    await p.context().close();
  }, 60_000);

  it("issue 3037: asking for permission: the line says so, linked to the agent", async () => {
    if (skip()) return;
    const p = await open({
      working: 0,
      queued: 1,
      held: "permission",
      link: "/agents?project=north&agent=hub-one",
    });
    await p.waitForSelector(`${line} [data-held="permission"]`);
    expect(await p.locator(`${line} [data-held="not_at_prompt"]`).count()).toBe(
      0,
    );
    expect(
      await p.getAttribute(`${line} [data-held="permission"] a`, "href"),
    ).toBe("/agents?project=north&agent=hub-one");
    await p.context().close();
  }, 60_000);

  it("issue 3038: the Hub record link uses the kit's link colour, light and dark, visited too", async () => {
    if (skip()) return;
    const p = await open({
      working: 1,
      queued: 0,
      artifact: "Pricing page",
      url: "https://hub.example.test/a/doc#th_1",
    });
    await p.waitForSelector(`${line} a`);
    for (const scheme of ["light", "dark"] as const) {
      await p.emulateMedia({ colorScheme: scheme });
      const got = await p.evaluate((sel) => {
        const a = document.querySelector(sel) as HTMLElement;
        const probe = document.createElement("span");
        probe.style.color = "var(--accent-text)";
        a.parentElement!.append(probe);
        const want = getComputedStyle(probe).color;
        probe.remove();
        return { link: getComputedStyle(a).color, want };
      }, `${line} a`);
      expect(got.link).toBe(got.want);
    }
    const visited = await p.evaluate(() => {
      const found: string[] = [];
      for (const sheet of Array.from(document.styleSheets))
        for (const rule of Array.from(sheet.cssRules))
          if (
            rule instanceof CSSStyleRule &&
            rule.selectorText.includes(".aghub a") &&
            rule.selectorText.includes(":visited")
          )
            found.push(rule.style.getPropertyValue("color"));
      return found;
    });
    expect(visited).toContain("var(--accent-text)");
    await p.context().close();
  }, 60_000);

  it("nothing: no line", async () => {
    if (skip()) return;
    const p = await open({ working: 0, queued: 0 });
    expect(await p.$(line)).toBeNull();
    await p.context().close();
  }, 60_000);

  it("in Japanese", async () => {
    if (skip()) return;
    expect(await s!.settings({ language: "ja" })).toBe(200);
    try {
      const p = await open({ working: 3, queued: 0 });
      await p.waitForSelector(line);
      expect((await p.textContent(line))?.trim()).toBe(
        "Hub のコメント 3 件に対応中",
      );
      await p.context().close();
    } finally {
      await s!.settings({ language: null });
    }
  }, 60_000);

  it("no page errors", () => {
    expect(errors).toEqual([]);
  });
});
