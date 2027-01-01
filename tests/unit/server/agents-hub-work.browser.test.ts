import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { signInPage } from "./helpers/signed-in.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import {
  closeFakeDeliveryHub,
  fakeDeliveryHub,
  startFakeDeliveryHub,
} from "./helpers/fake-delivery-hub.js";
import { catalogOf } from "./helpers/en-catalog.js";
import { until } from "../helpers/find.js";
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

const TOKEN = "hubi_TESTONLY_702";
const BODY = "ward-702-comment";
const hub = fakeDeliveryHub();
let connected: AgentsPageServer | null = null;
let tokenDir = "";

const noticeRaised = () =>
  until(
    "Den to raise the bell notice",
    async () => {
      const r = await asPerson(connected!.stateDir, () =>
        fetch(`${connected!.base}/api/notifications`, {
          headers: denAuth(connected!.stateDir),
        }),
      );
      return (await r.text()).includes("bell.m.hubCommentsRejected");
    },
    { timeout: 90_000, every: 500 },
  );

async function connectedPage(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, connected!.base);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, connected!.stateDir, connected!.base, "/");
  return p;
}

const bellLine = (p: Page, lang: string) => {
  const said = catalogOf(lang)["bell.m.hubCommentsRejected"]!;
  return p.locator('#den-bell-pop [data-kind="service"]', {
    hasText: said.replace("__DEN_TITLE__", "").replace(/\s*[(（].*$/, ""),
  });
};

async function openBell(p: Page): Promise<void> {
  await p.click("#den-bell");
  await p.locator('#den-bell-pop [data-bell="all"]').waitFor();
  await p.locator('#den-bell-pop [data-bell="updates"]').click();
}

describe("issue 702: a Hub comment on an install that only this machine reaches", () => {
  beforeAll(async () => {
    if (skip()) return;
    await startFakeDeliveryHub(hub, TOKEN);
    tokenDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-702-"));
    const tokenFile = path.join(tokenDir, "hub-token");
    fs.writeFileSync(tokenFile, TOKEN, { mode: 0o600 });
    connected = await startAgentsPageServer({
      userYml:
        `hub:\n  url: ${hub.url}\n  token: "file:${tokenFile}"\n` +
        "  delivery_heartbeat_seconds: 5\n  delivery_poll_seconds: 5\n" +
        "  delivery_alert_minutes: 0.05\n",
    });
  }, 90_000);

  afterAll(async () => {
    await closeBrowserSuite({ browsers: [], servers: [connected] });
    closeFakeDeliveryHub(hub);
    if (tokenDir) fs.rmSync(tokenDir, { recursive: true, force: true });
  });

  it("Hub doesn't take the install's token: the bell says so, in en, es and ja", async () => {
    if (skip()) return;
    await noticeRaised();
    for (const lang of ["en", "es", "ja"]) {
      expect(await connected!.settings({ language: lang })).toBe(200);
      const p = await connectedPage();
      try {
        await p.waitForSelector("#den-bell");
        await openBell(p);
        await bellLine(p, lang).waitFor({ timeout: 90_000 });
      } finally {
        await p.context().close();
      }
    }
    await connected!.settings({ language: null });
  }, 180_000);

  it("once Hub takes it, the comment reaches the agent and the line goes", async () => {
    if (skip()) return;
    await noticeRaised();
    const p = await connectedPage();
    await openBell(p);
    await bellLine(p, "en").waitFor({ timeout: 90_000 });
    hub.refusing = false;
    await until("Den to open the stream", async () => hub.streams.length > 0, {
      timeout: 90_000,
    });
    const started = await asPerson(connected!.stateDir, () =>
      fetch(`${connected!.base}/api/workspaces/north/agents`, {
        method: "POST",
        headers: {
          ...denAuth(connected!.stateDir),
          "content-type": "application/json",
        },
        body: JSON.stringify({ persona: "planner" }),
      }),
    );
    expect(started.status).toBe(200);
    const pty = connected!.made.at(-1)!;
    pty.emit("> ");
    const d = {
      id: "d-702",
      agent: "planner",
      project: "north",
      thread: {
        kind: "comment",
        id: "th_702",
        url: `${hub.url}/c/acme-co/a/doc#th_702`,
        artifact: "Pricing page",
      },
      author: {
        id: "u_me",
        login: "pat",
        name: "Pat Example",
        kind: "person",
        verified: "hub_session",
      },
      body: BODY,
      created_at: "2026-11-13T09:00:00Z",
    };
    for (const r of hub.streams)
      r.write(`id: ${d.id}\nevent: delivery\ndata: ${JSON.stringify(d)}\n\n`);
    await until(
      "the comment to be typed",
      async () => Buffer.concat(pty.writes).toString().includes(BODY),
      { timeout: 90_000 },
    );
    await bellLine(p, "en").waitFor({ state: "detached", timeout: 90_000 });
    await p.context().close();
    expect(errors).toEqual([]);
  }, 240_000);
});
