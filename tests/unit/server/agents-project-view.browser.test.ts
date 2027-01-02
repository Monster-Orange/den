import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import type { ScriptedPty } from "../../sessions/helpers/fake-pty.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let host: HostClient | null = null;
const sid: Record<string, string> = {};
const ptys: Record<string, ScriptedPty> = {};
const shells: Record<string, string> = {};

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  host = await connectHost(sessionPaths(s.stateDir).socket);
  await run("ada", "north", "2026-11-13T09:00:00.000Z");
  for (const ws of ["north", "south"]) {
    const p = await open(`/agents?terminal=1&ws=${ws}`);
    await p.waitForFunction(() => !/terminal=1/.test(location.search));
    await p.waitForFunction(
      () => !!new URLSearchParams(location.search).get("open"),
    );
    const ids = (new URL(p.url()).searchParams.get("open") ?? "").split(",");
    shells[ws] = ids.find((x) => !Object.values(shells).includes(x)) ?? "";
    await p.context().close();
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [host, s],
  });
});

async function run(id: string, ws: string, startedAt: string): Promise<void> {
  const info = await host!.start({
    name: `acme-${ws}:${id}`,
    cwd: s!.wsDir(ws),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  sid[id] = info.ref.id;
  ptys[id] = s!.made[s!.made.length - 1];
  s!.seed({
    id,
    persona: "planner",
    workspace: ws,
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: `acme-${ws}:${id}`,
    startedAt,
  });
  ptys[id].emit(`${id} ready\r\n$ `);
}

async function chooseInTopBar(p: Page, ws: string): Promise<void> {
  await p.evaluate(
    (ws) =>
      (
        window as unknown as {
          denShell: { api(m: string, u: string, b: unknown): Promise<unknown> };
        }
      ).denShell.api("POST", "/api/scope", { scope: ws }),
    ws,
  );
  const u = new URL(p.url());
  u.searchParams.delete("ws");
  u.searchParams.set("project", ws);
  await p.goto(u.toString());
}

const param = (p: Page, k: string) => new URL(p.url()).searchParams.get(k);
const toLine = async (p: Page) =>
  (
    await p
      .locator(".pane:not([hidden]) .agto")
      .first()
      .textContent({ timeout: 5000 })
  )?.trim() ?? "";
const FRONT_TO = "section[data-id]:not([hidden]) [data-to]:not(:empty)";
const frontId = (p: Page) =>
  p.$eval(".pane:not([hidden])", (x) => (x as HTMLElement).dataset.id ?? "");

async function open(next: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
    try {
      localStorage.removeItem("den-agents-open");
      localStorage.removeItem("den-terminals-open");
    } catch {
      /* empty */
    }
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, next);
  return p;
}

const listed = (p: Page) =>
  p.$$eval(
    "#agl div[data-band] button[data-id][data-ws], #agl [data-stopped] div[data-state][data-ws]",
    (xs) => [...new Set(xs.map((x) => (x as HTMLElement).dataset.ws))],
  );
const tabs = (p: Page) =>
  p.$$eval(".agtab[data-id]", (xs) =>
    xs.map((x) => (x as HTMLElement).dataset.id),
  );
const listedT = (p: Page) =>
  p.$$eval("#agl [data-shell][data-ws]", (xs) => [
    ...new Set(xs.map((x) => (x as HTMLElement).dataset.ws)),
  ]);
const openIn = (u: URL) =>
  (u.searchParams.get("open") ?? "").split(",").filter(Boolean);
const openParam = (p: Page) => openIn(new URL(p.url()));

async function quiet(state: () => string, ticks: number): Promise<void> {
  let last = state();
  let same = 0;
  await until(() => {
    const now = state();
    same = now === last ? same + 1 : 0;
    last = now;
    return same >= ticks;
  }, 10_000);
}

async function until(cond: () => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("#80: a project's view holds only its own", () => {
  it("the list, the tabs and ?open= hold north's; south's tab is hidden, said in one line", async () => {
    if (!browser) return;
    expect(shells.north && shells.south).toBeTruthy();
    const p = await open(
      `/terminals?ws=north&layout=tabs&open=${shells.north},${shells.south}`,
    );
    await p.waitForSelector("#agl [data-shell]");
    await p.waitForTimeout(500);
    expect(await listedT(p)).toEqual(["north"]);
    expect(await tabs(p)).toEqual([shells.north]);
    expect(openParam(p)).toEqual([shells.north]);
    const note = p.locator('#agl [data-note="other-tabs"]');
    expect((await note.textContent())?.replace(/\s+/g, " ").trim()).toBe(
      "1 tab from other projects hidden · Show in All active",
    );
    await note.locator("button").click();
    await p.waitForFunction(
      () => !new URLSearchParams(location.search).get("ws"),
    );
    await p.waitForSelector(`.agtab[data-id="${shells.south}"]`);
    expect((await tabs(p)).sort()).toEqual([shells.north, shells.south].sort());
    expect(((await listedT(p)) as string[]).sort()).toEqual(["north", "south"]);
    await p.context().close();
  }, 60_000);

  it("a link to one agent in another project switches to its project, then opens it", async () => {
    if (!browser) return;
    s!.seed({
      id: "scout",
      persona: "reviewer",
      workspace: "south",
      resumeToken: "77777777-7777-4777-8777-777777777777",
      stoppedAt: "2026-11-06T10:00:00.000Z",
    });
    const p = await open(`/agents?ws=north&agent=scout`);
    await p.waitForFunction(
      () =>
        new URLSearchParams(location.search).get("ws") === "south" ||
        new URLSearchParams(location.search).get("project") === "south",
    );
    await p.waitForSelector('#agl .agst[data-agent="scout"]');
    expect(await listed(p)).not.toContain("north");
    await p.context().close();
  }, 60_000);

  it("deliberately opening another project's agent says so, and Back returns", async () => {
    if (!browser) return;
    const p = await open(`/agents?project=north&agent=scout`);
    await p.waitForFunction(
      () => new URLSearchParams(location.search).get("project") === "south",
    );
    const note = p.locator('#agl [data-note="switched"]');
    await note.waitFor();
    expect((await note.textContent())?.replace(/\s+/g, " ").trim()).toBe(
      "Switched to south · Back to north",
    );
    await p.waitForFunction(() =>
      /south/.test(document.getElementById("ws-pill")?.textContent ?? ""),
    );
    await p.reload();
    await p.waitForSelector("#agl .wsg");
    expect(param(p, "project")).toBe("south");
    expect(await listed(p)).toEqual(["south"]);
    await p.context().close();
  }, 60_000);

  it("Back to the project you came from", async () => {
    if (!browser) return;
    const p = await open(`/agents?project=north&agent=scout`);
    const note = p.locator('#agl [data-note="switched"]');
    await note.waitFor();
    await p.locator('[data-agd="close"]').click();
    await note.locator("button").click();
    await p.waitForFunction(
      () => new URLSearchParams(location.search).get("project") === "north",
    );
    await p.waitForFunction(() => {
      const xs = Array.from(
        document.querySelectorAll(
          "#agl div[data-band] button[data-id][data-ws], #agl [data-stopped] div[data-state][data-ws]",
        ),
      );
      return (
        xs.length > 0 &&
        xs.every((x) => (x as HTMLElement).dataset.ws === "north")
      );
    });
    expect(await listed(p)).toEqual(["north"]);
    await p.waitForFunction(() =>
      /north/.test(document.getElementById("ws-pill")?.textContent ?? ""),
    );
    await expect(p.locator("#ws-pill").textContent()).resolves.toContain(
      "north",
    );
    await p.context().close();
  }, 60_000);
});

describe("#80: scope wins", () => {
  it("choosing a project with no running agent: the pane says to pick one there", async () => {
    if (!browser) return;
    const p = await open(`/agents?project=north&layout=focus&open=${sid.ada}`);
    await p.waitForSelector(`.pane[data-id="${sid.ada}"]`);
    expect(await toLine(p)).toBe("To ada · north");
    await chooseInTopBar(p, "south");
    await p.waitForSelector("#agl .wsg");
    await p.waitForTimeout(500);
    expect(await listed(p)).toEqual(["south"]);
    expect(
      await p.$$(`.pane[data-id="${sid.ada}"]:not([hidden])`),
    ).toHaveLength(0);
    expect((await p.locator("#agr").textContent())?.trim()).toContain(
      "Pick an agent in south",
    );
    expect(ptys.ada.signals).toEqual([]);
    expect(
      (await p.locator('#agl [data-note="other-tabs"]').textContent())
        ?.replace(/\s+/g, " ")
        .trim(),
    ).toBe("1 tab from other projects hidden · Show in All active");
    await p.context().close();
  }, 60_000);

  it("choosing a project moves the pane and the To line to its most recent agent", async () => {
    if (!browser) return;
    await run("bo", "south", "2026-11-13T09:05:00.000Z");
    const p = await open(`/agents?project=north&layout=focus&open=${sid.ada}`);
    await p.waitForSelector(`.pane[data-id="${sid.ada}"]`);
    await chooseInTopBar(p, "south");
    await p.waitForSelector(`.pane[data-id="${sid.bo}"]:not([hidden])`);
    expect(await listed(p)).toEqual(["south"]);
    expect(await frontId(p)).toBe(sid.bo);
    expect(await toLine(p)).toBe("To bo · south");
    expect(param(p, "project")).toBe("south");
    expect(openParam(p)).toEqual([sid.bo]);
    await p.context().close();
  }, 60_000);

  it("stop-ship: typing reaches exactly the To line's agent after a project switch, a tab switch and a reload", async () => {
    if (!browser) return;
    if (!sid.bo) await run("bo", "south", "2026-11-13T09:05:00.000Z");
    if (!sid.cy) await run("cy", "south", "2026-11-13T09:01:00.000Z");
    const p = await open(`/agents?project=north&layout=tabs&open=${sid.ada}`);
    await p.waitForSelector(`.pane[data-id="${sid.ada}"]`);
    await chooseInTopBar(p, "south");
    await p.waitForSelector(
      `section[data-id="${sid.bo}"]:not([hidden]), section[data-id="${sid.cy}"]:not([hidden])`,
    );
    await p.click(`#agl button[data-id="${sid.bo}"]`);
    await p.waitForSelector(`section[data-id="${sid.bo}"]:not([hidden])`);
    await p.click(`#agl button[data-id="${sid.cy}"]`);
    await p.waitForSelector(`section[data-id="${sid.cy}"]:not([hidden])`);
    await p.click(`.agtab[data-id="${sid.bo}"]`);
    await p.waitForSelector(`.pane[data-id="${sid.bo}"]:not([hidden])`);
    await p.reload();
    await p.waitForSelector(`section[data-id="${sid.cy}"]`, {
      state: "attached",
    });
    await p.waitForSelector(`section[data-id="${sid.bo}"]`, {
      state: "attached",
    });
    await p.waitForSelector(FRONT_TO);
    expect(await frontId(p)).toBe(sid.bo);
    expect(param(p, "project")).toBe("south");
    expect(await toLine(p)).toBe("To bo · south");
    await p.waitForFunction(
      (i) =>
        (
          document.querySelector(`section[data-id="${i}"]`)?.textContent ?? ""
        ).includes("bo ready"),
      sid.bo,
      { timeout: 20_000 },
    );
    await p.click(".pane:not([hidden]) .term");
    const from = s!.made.map((x) => x.writes.length);
    const reached = () =>
      s!.made.filter((x, i) =>
        Buffer.concat(x.writes.slice(from[i]))
          .toString()
          .includes("zz-stop-ship"),
      );
    await p.keyboard.type("zz-stop-ship");
    await until(() => reached().length > 0, 10_000);
    await quiet(() => s!.made.map((x) => x.writes.length).join(","), 6);
    expect(reached()).toEqual([ptys.bo]);
    await p.context().close();
  }, 90_000);

  it("issue 1467: ?front= brings its tab in front when it isn't the last one opened", async () => {
    if (!browser) return;
    if (!sid.bo) await run("bo", "south", "2026-11-13T09:05:00.000Z");
    if (!sid.cy) await run("cy", "south", "2026-11-13T09:01:00.000Z");
    const p = await open(
      `/agents?project=south&layout=tabs&open=${sid.bo},${sid.cy}&front=${sid.bo}`,
    );
    await p.waitForSelector(`section[data-id="${sid.bo}"]`, {
      state: "attached",
    });
    await p.waitForSelector(`section[data-id="${sid.cy}"]`, {
      state: "attached",
    });
    await p.waitForSelector(FRONT_TO);
    expect(await frontId(p)).toBe(sid.bo);
    expect(await toLine(p)).toContain("bo");
    expect(param(p, "front")).toBe(sid.bo);
    expect(openParam(p)).toEqual([sid.bo, sid.cy]);
    await p.context().close();
  }, 60_000);
});

describe("#80: opening another project's agent from elsewhere", () => {
  const fromPalette = async (p: Page, typed: string, hit: RegExp) => {
    await p.click("#den-search");
    await p.fill("#den-pal-q", typed);
    await p
      .locator('#den-pal-list li[role="option"]')
      .filter({ hasText: hit })
      .first()
      .click({ timeout: 10_000 });
  };
  const switchedNote = async (p: Page) =>
    (await p.locator('#agl [data-note="switched"]').textContent())
      ?.replace(/\s+/g, " ")
      .trim();

  it("⌘K, another project's agent: its project first, then that agent, never the picked project's latest", async () => {
    if (!browser) return;
    if (!sid.bo) await run("bo", "south", "2026-11-13T09:05:00.000Z");
    const p = await open(`/agents?project=south&layout=focus`);
    await p.waitForSelector("#agl .wsg");
    await fromPalette(p, "ada", /north \/ .*ada/);
    await p.waitForURL(
      (u) => openIn(u).length > 0 && !u.searchParams.has("claim"),
    );
    await p.waitForSelector(FRONT_TO);
    expect(await toLine(p)).toBe("To ada · north");
    expect(await frontId(p)).toBe(sid.ada);
    expect(openParam(p)).toEqual([sid.ada]);
    expect(await listed(p)).toEqual(["north"]);
    expect(param(p, "project")).toBe("north");
    expect(await switchedNote(p)).toBe("Switched to north · Back to south");
    await p.context().close();
  }, 60_000);

  it("⌘K, another project's terminal: its project first, then that terminal", async () => {
    if (!browser) return;
    const p = await open(`/terminals?project=south&open=${shells.south}`);
    await p.waitForSelector(`section[data-id="${shells.south}"]`);
    await fromPalette(p, "terminal north", /Terminals › north \//);
    await p.waitForSelector(`section[data-id="${shells.north}"]:not([hidden])`);
    expect(openParam(p)).toEqual([shells.north]);
    expect(await listedT(p)).toEqual(["north"]);
    await p.context().close();
  }, 60_000);

  it("an address nobody just clicked still keeps the picked project", async () => {
    if (!browser) return;
    if (!sid.cy) await run("cy", "south", "2026-11-13T09:01:00.000Z");
    const p = await open(`/agents?project=south&layout=focus&open=${sid.ada}`);
    await p.waitForSelector(FRONT_TO);
    expect(await toLine(p)).toBe("To cy · south");
    expect(param(p, "project")).toBe("south");
    await p.context().close();
  }, 60_000);

  it("a service's panel: Open on an agent opens that agent", async () => {
    if (!browser) return;
    expect(await s!.settings({ shell: { pins: ["notes"] } })).toBe(200);
    const p = await open(`/services?project=north`);
    await p.click('.den-rail [data-pin="notes"]');
    const ada = '.den-svp-ag[data-agent="ada"]';
    await p.waitForSelector(ada, { state: "attached" });
    if (!(await p.isVisible(ada))) await p.click(".den-svp-also > summary");
    await p.click(`${ada} [data-svx="ag"]`);
    await p.waitForURL(/\/agents/);
    await p.waitForSelector(`.pane[data-id="${sid.ada}"]:not([hidden])`, {
      timeout: 10_000,
    });
    expect(openParam(p)).toEqual([sid.ada]);
    await p.context().close();
  }, 60_000);
});
