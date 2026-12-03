import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, BrowserContext, Page } from "playwright";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import { launchBrowser } from "../helpers/browser.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";

let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
let browser: Browser | null = null;
let latest = "";
const errors: string[] = [];

const AGENTS = [
  ["planner", "planner", "north"],
  ["builder", "builder", "south"],
] as const;
const sid: Record<string, string> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  host = await connectHost(sessionPaths(s.stateDir).socket);
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
  for (const [id, persona, ws] of AGENTS) {
    const info = await host.start({
      name: `acme-${ws}:${id}`,
      cwd: s.wsDir(ws),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    sid[id] = info.ref.id;
    s.made[s.made.length - 1].emit(`${id} ready\r\n$ `);
    s.seed({
      id,
      persona,
      workspace: ws,
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-${ws}:${id}`,
    });
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [host, s] });
});

const skip = () => !browser;

async function open(
  url: string,
  opts: {
    width?: number;
    before?: (ctx: BrowserContext) => Promise<void>;
  } = {},
): Promise<Page> {
  const width = opts.width ?? 1440;
  const ctx = await browser!.newContext({
    viewport: { width, height: width > 400 ? 900 : 844 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, latest);
  await opts.before?.(ctx);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  await p.goto(`${s!.base}${url}`);
  return p;
}

const agentsUrl = () =>
  `/agents?layout=tabs&open=${sid.planner},${sid.builder}`;

async function agentsPage(width?: number): Promise<Page> {
  const p = await open(agentsUrl(), { width });
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id][data-pc]", {
    timeout: 20_000,
  });
  return p;
}

const colours = (p: Page) =>
  p.evaluate(
    (rows) => {
      const pc = (sel: string) =>
        document.querySelector(sel)?.getAttribute("data-pc") ?? null;
      const out: Record<string, Record<string, string | null>> = {};
      for (const [id, ws] of rows)
        out[ws] = {
          row: pc(`#agl .agr[data-id="${id}"]`),
          group: pc(`#agl [data-id="${id}"] [data-ptag="project"]`),
        };
      return out;
    },
    AGENTS.map(([id, , ws]) => [sid[id], ws] as const),
  );

const computed = (p: Page, sel: string, prop: string) =>
  p.evaluate(
    ([sl, pr]) => {
      const e = document.querySelector(sl);
      if (!e) throw new Error(`nothing matches ${sl}`);
      return getComputedStyle(e).getPropertyValue(pr);
    },
    [sel, prop] as const,
  );

describe("project colours (issue 168)", () => {
  it.each([1440, 1280, 390])(
    "two projects differ (Automatic); every part of an agent wears its project's colour, the same after a reload (%i)",
    async (width) => {
      if (skip()) return;
      expect(await s!.settings({ shell: { projectColours: null } })).toBe(200);
      const p = await agentsPage(width);
      const first = await colours(p);
      expect(first.north.row).toBeTruthy();
      expect(first.south.row).toBeTruthy();
      expect(first.north.row).not.toBe(first.south.row);
      expect(first.north.group).toBe(first.north.row);
      expect(first.south.group).toBe(first.south.row);
      for (const [id] of AGENTS) {
        const row = `#agl .agr[data-id="${sid[id]}"]`;
        const want = await computed(p, row, "border-left-color");
        expect(await computed(p, `${row} .agtile`, "background-color")).toBe(
          want,
        );
        expect(
          await p.getAttribute(
            `#agr [role="tab"][data-id="${sid[id]}"]`,
            "data-pc",
          ),
        ).toBe(await p.getAttribute(row, "data-pc"));
        await p.click(`#agr [role="tab"][data-id="${sid[id]}"]`);
        const pane = `#agr .pane[data-id="${sid[id]}"]`;
        await p.waitForSelector(`${pane}[data-pc]`);
        expect(await computed(p, `${pane} .agto`, "border-left-color")).toBe(
          want,
        );
        expect(await computed(p, `${pane} .bar2`, "border-bottom-color")).toBe(
          want,
        );
        const front = `#agl .agr[aria-current="true"]`;
        await p.waitForSelector(`${front}[data-id="${sid[id]}"]`);
        expect(await computed(p, front, "outline-style")).toBe("solid");
        expect(Number(await computed(p, `${front} .nm`, "font-weight"))).toBe(
          600,
        );
        expect(await computed(p, front, "border-left-color")).toBe(want);
      }
      await p.reload();
      await p.waitForSelector("#agl:not([aria-busy]) button[data-id][data-pc]");
      expect(await colours(p)).toEqual(first);
      await p.context().close();
    },
    60_000,
  );

  it("the bell's project groups carry their project's colour", async () => {
    if (skip()) return;
    expect(await s!.settings({ shell: { projectColours: null } })).toBe(200);
    const st = new NotificationStore(s!.stateDir);
    for (const [id, , ws] of AGENTS)
      st.add({
        kind: "mention",
        subject: `agent:${id}`,
        scope: `workspace/${ws}`,
        text: `${id} mentioned you`,
      });
    const p = await agentsPage();
    const want = await colours(p);
    await p.click("#den-bell");
    for (const [, , ws] of AGENTS)
      expect(
        await p
          .locator(
            `#den-bell-pop section[data-scope="workspace/${ws}"] [data-pc]`,
          )
          .getAttribute("data-pc"),
      ).toBe(want[ws].row);
    for (const [id, , ws] of AGENTS)
      expect(
        await computed(
          p,
          `#den-bell-pop section[data-scope="workspace/${ws}"] [data-pc]`,
          "background-color",
        ),
      ).toBe(
        await computed(
          p,
          `#agl .agr[data-id="${sid[id]}"]`,
          "border-left-color",
        ),
      );
    await p.context().close();
  }, 60_000);

  it("the top bar's chip carries the project in view's colour", async () => {
    if (skip()) return;
    const p = await open("/agents?ws=north");
    await p.waitForSelector("#ws-pill [data-pc]", { timeout: 20_000 });
    const chip = await p.getAttribute("#ws-pill [data-pc]", "data-pc");
    await p.waitForSelector("#agl:not([aria-busy]) button[data-id][data-pc]");
    expect(chip).toBe(
      await p.getAttribute("#agl [data-ws][data-pc]", "data-pc"),
    );
    await p.context().close();
  }, 60_000);

  const TITLE = { en: "Colour for", es: "Color de", ja: "の色" } as const;
  const PICKS = [
    ["en", 1440, "teal"],
    ["en", 390, "gold"],
    ["es", 1440, "pink"],
    ["es", 390, "slate"],
    ["ja", 1440, "brown"],
    ["ja", 390, "purple"],
  ] as const;
  for (const [lang, width, pick] of PICKS)
    it(`a chosen colour survives a reload (${lang}, ${width})`, async () => {
      if (skip()) return;
      expect(await s!.settings({ language: lang === "en" ? null : lang })).toBe(
        200,
      );
      const p = await open("/local-dev", { width });
      const dot = `#ws-list [data-pc-pick="north"]`;
      await p.waitForSelector(dot, { state: "attached", timeout: 20_000 });
      await p.$eval(dot, (b) => (b as HTMLElement).click());
      await p.waitForSelector("#pcp-dlg[open]");
      expect(await p.textContent("#pcp-h")).toContain(TITLE[lang]);
      await p.click(`#pcp-dlg input[value="${pick}"]`, { force: true });
      await p.click('#pcp-dlg [data-dk="save"]');
      await p.waitForSelector("#pcp-dlg", { state: "detached" });
      await p.waitForFunction(
        (c) =>
          document
            .querySelector('#ws-list [data-name="north"]')
            ?.getAttribute("data-pc") === c,
        pick,
      );
      await p.context().close();
      const a = await agentsPage(width);
      expect((await colours(a)).north.row).toBe(pick);
      await a.context().close();
      const set = await open("/", { width });
      const row = await openSettingRow(set, s!.base, "workspace.colour", {
        project: "north",
      });
      const now = row.locator('input[type="radio"]:checked');
      await row
        .locator('label:has(input[type="radio"]:checked)')
        .waitFor({ timeout: 20_000 });
      expect(await now.getAttribute("data-dn-shows")).toBe(pick);
      await set.context().close();
    }, 90_000);

  it("Automatic again takes the choice away", async () => {
    if (skip()) return;
    expect(await s!.settings({ language: null })).toBe(200);
    expect(
      await s!.settings({ shell: { projectColours: { north: null } } }),
    ).toBe(200);
    const got = (await s!.settingsGet()) as {
      shell?: { projectColours?: Record<string, string> };
    };
    expect(got.shell?.projectColours).toEqual({});
  });

  it("a colour chosen in one tab repaints another's chip and agents, no reload", async () => {
    if (skip()) return;
    expect(await s!.settings({ language: null })).toBe(200);
    expect(
      await s!.settings({ shell: { projectColours: { north: null } } }),
    ).toBe(200);
    const a = await open("/agents?ws=north");
    await a.waitForSelector("#ws-pill [data-pc]", { timeout: 20_000 });
    await a.waitForSelector("#agl:not([aria-busy]) button[data-id][data-pc]");
    const was = await a.getAttribute("#ws-pill [data-pc]", "data-pc");
    const pick = was === "blue" ? "teal" : "blue";
    const b = await a.context().newPage();
    b.on("pageerror", (e) => errors.push(`/local-dev: ${e.message}`));
    await b.goto(`${s!.base}/local-dev`);
    const dot = `#ws-list [data-pc-pick="north"]`;
    await b.waitForSelector(dot, { state: "attached", timeout: 20_000 });
    await b.$eval(dot, (e) => (e as HTMLElement).click());
    await b.waitForSelector("#pcp-dlg[open]");
    await b.click(`#pcp-dlg input[value="${pick}"]`, { force: true });
    await b.click('#pcp-dlg [data-dk="save"]');
    await b.waitForSelector("#pcp-dlg", { state: "detached" });
    await a.waitForFunction(
      (c) =>
        document
          .querySelector("#ws-pill [data-pc]")
          ?.getAttribute("data-pc") === c,
      pick,
      { timeout: 10_000 },
    );
    await a.waitForFunction(
      ([id, c]) =>
        document
          .querySelector(`#agl button[data-id="${id}"]`)
          ?.getAttribute("data-pc") === c,
      [sid.planner, pick] as const,
      { timeout: 10_000 },
    );
    await a.context().close();
    expect(
      await s!.settings({ shell: { projectColours: { north: null } } }),
    ).toBe(200);
  }, 90_000);

  it("issue 1315: a tab picked while the page still opens its ?open= panes stays in front", async () => {
    if (skip()) return;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const p = await open(agentsUrl(), {
      before: async (ctx) => {
        await ctx.route(/\/vendor\/xterm\.mjs/, async (route) => {
          await held;
          await route.continue();
        });
      },
    });
    try {
      const tab = `#agr [role="tab"][data-id="${sid.planner}"]`;
      await p.waitForSelector(tab);
      expect(
        await p.$(`#agr [role="tab"][data-id="${sid.builder}"]`),
      ).toBeNull();
      await p.click(tab);
      release();
      await p.waitForSelector(`#agr [role="tab"][data-id="${sid.builder}"]`);
      const selected = () =>
        p.$$eval('#agr [role="tab"][aria-selected="true"]', (ts) =>
          ts.map((t) => t.getAttribute("data-id")),
        );
      expect(await selected()).toEqual([sid.planner]);
    } finally {
      await p.context().close();
    }
  }, 60_000);

  it("issue 1315: once every pane is open, picks and ?front= work as before", async () => {
    if (skip()) return;
    const p = await open(agentsUrl());
    try {
      const tab = (id: string) => `#agr [role="tab"][data-id="${sid[id]}"]`;
      const inFront = (id: string) =>
        p.waitForSelector(`${tab(id)}[aria-selected="true"]`);
      await p.waitForSelector(`#agr [role="tab"][data-id="${sid.planner}"]`);
      await p.waitForSelector(`#agr [role="tab"][data-id="${sid.builder}"]`);
      await inFront("builder");
      await p.click(tab("planner"));
      await inFront("planner");
      await p.click(tab("builder"));
      await inFront("builder");
      await p.goto(`${s!.base}${agentsUrl()}&front=${sid.planner}`);
      await inFront("planner");
    } finally {
      await p.context().close();
    }
  }, 60_000);

  it("no page errors", () => {
    expect(errors).toEqual([]);
  });
});
