import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const ag: Record<string, { id: string; sid: string; token: string }> = {};
const errors: string[] = [];
let latest = "";

async function startAgent(ws: string, role: string): Promise<void> {
  const r = await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}/api/workspaces/${ws}/agents`, {
      method: "POST",
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ persona: "planner" }),
    }),
  );
  expect(r.status).toBe(200);
  const token = actorTokenOf(s!.made.at(-1)!.opts.env) ?? "";
  s!.made.at(-1)!.emit("> ");
  const list = (await (
    await asPerson(s!.stateDir, () =>
      fetch(`${s!.base}/api/sessions`, { headers: denAuth(s!.stateDir) }),
    )
  ).json()) as {
    sessions: { id: string; agent?: string }[];
  };
  const row = list.sessions.find(
    (x) => !!x.agent && !Object.values(ag).some((a) => a.id === x.agent),
  )!;
  ag[role] = { id: row.agent!, sid: row.id, token };
}

const say = (role: string, body: unknown) =>
  fetch(`${s!.base}/api/agents/self/attention`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${ag[role].token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const [newest] = (await (await fetch(`${s!.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
  await startAgent("north", "planner");
  await startAgent("north", "builder");
  await startAgent("south", "reviewer");
  await startAgent("north", "scribe");
  expect(
    (
      await say("planner", {
        event: "waiting",
        why: "permission",
        what: "Bash",
        hooked: true,
      })
    ).status,
  ).toBe(200);
  expect(
    (await say("builder", { event: "resumed", from: "prompt" })).status,
  ).toBe(200);
  expect((await say("builder", { event: "finished" })).status).toBe(200);
  expect(
    (await say("reviewer", { event: "resumed", from: "tool", what: "Read" }))
      .status,
  ).toBe(200);
  await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}/api/scope`, {
      method: "POST",
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ scope: "all" }),
    }),
  );
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser || !s;

async function open(path: string, width = 1280, by?: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      localStorage.setItem(k, v);
  }, latest);
  if (by)
    await ctx.addInitScript((v) => {
      if (sessionStorage.getItem("t-by-set")) return;
      sessionStorage.setItem("t-by-set", "1");
      localStorage.setItem("den-agents-by", v);
    }, by);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, path);
  await p.waitForSelector(
    by === "project" ? "#agl [role='group'][data-ws]" : "#agl div[data-band]",
    { timeout: 20_000 },
  );
  return p;
}

async function bands(p: Page): Promise<[string, string[]][]> {
  const all = await p.$$eval("#agl div[data-band]", (bs) =>
    bs.map(
      (b) =>
        [
          (b as HTMLElement).dataset.band ?? "",
          [...b.querySelectorAll("button[data-kind]")].map(
            (r) => (r as HTMLElement).dataset.id ?? "",
          ),
        ] as [string, string[]],
    ),
  );
  const mine = new Set(Object.values(ag).map((a) => a.sid));
  return all
    .map(
      ([b, ids]) => [b, ids.filter((x) => mine.has(x))] as [string, string[]],
    )
    .filter(([, ids]) => ids.length > 0);
}

describe("Mark all seen (issue 2546)", () => {
  it("one button on the Done, not seen header marks every finished agent seen; they leave Done; Undo brings them back", async () => {
    if (skip()) return;
    const p = await open("/agents?ws=north");
    const doneIds = async () =>
      (await bands(p)).filter(([b]) => b === "done").flatMap(([, ids]) => ids);
    expect(await doneIds()).toEqual([ag.builder.sid]);
    const btn = p.locator('#agl [data-band="done"] [data-act="mark-seen"]');
    await btn.click();
    await p.waitForFunction(
      () => !document.querySelector('#agl [data-band="done"]'),
      undefined,
      { timeout: 10_000 },
    );
    expect(await doneIds()).toEqual([]);
    expect(
      (await bands(p)).some(
        ([b, ids]) => b !== "done" && ids.includes(ag.builder.sid),
      ),
    ).toBe(true);
    await p.locator('[data-toast] [data-toast-btn="undo"]').click();
    await p.waitForSelector('#agl [data-band="done"]', { timeout: 10_000 });
    expect(await doneIds()).toEqual([ag.builder.sid]);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  const doneNow = async (p: Page) =>
    (await bands(p)).filter(([b]) => b === "done").flatMap(([, ids]) => ids);
  const press = async (p: Page, band = "done") => {
    await p
      .locator(`#agl [data-band="${band}"] [data-act="mark-seen"]`)
      .click();
    await p.locator('[data-toast] [data-toast-btn="undo"]').waitFor();
  };
  const reload = async (p: Page) => {
    await p.reload();
    await p.waitForSelector("#agl:not([aria-busy]) div[data-band]", {
      timeout: 20_000,
    });
  };
  const finishAgain = async (name: string) => {
    expect((await say(name, { event: "resumed", from: "prompt" })).status).toBe(
      200,
    );
    expect((await say(name, { event: "finished" })).status).toBe(200);
  };

  it("Undo still holds after the page is loaded again", async () => {
    if (skip()) return;
    const p = await open("/agents?ws=north");
    await press(p);
    await p.locator('[data-toast] [data-toast-btn="undo"]').click();
    await reload(p);
    expect(await doneNow(p)).toEqual([ag.builder.sid]);
    await p.context().close();
  }, 60_000);

  it("closing the toast keeps them seen after the page is loaded again", async () => {
    if (skip()) return;
    const p = await open("/agents?ws=north");
    await press(p);
    const told = p.waitForResponse((r) =>
      r.url().includes("/api/notifications/looking"),
    );
    await p.locator('[data-toast] [data-toast-btn="close"]').click();
    await told;
    await reload(p);
    expect(await doneNow(p)).toEqual([]);
    await p.context().close();
    await finishAgain("builder");
  }, 60_000);

  it("leaving the page before the toast goes tells the server, in a request that outlives the page", async () => {
    if (skip()) return;
    const p = await open("/agents?ws=north");
    expect(await doneNow(p)).toEqual([ag.builder.sid]);
    await press(p);
    await p.evaluate(`(() => {
      const real = window.fetch;
      window.fetch = (url, init) => {
        if (String(url).includes("/api/notifications/looking"))
          window.__keepalive = init?.keepalive === true;
        return real(url, init);
      };
    })()`);
    const told = p.waitForResponse((r) =>
      r.url().includes("/api/notifications/looking"),
    );
    await p.evaluate(`window.dispatchEvent(new Event("pagehide"))`);
    await told;
    expect(await p.evaluate(`window.__keepalive`)).toBe(true);
    expect(
      await p.locator('[data-toast] [data-toast-btn="undo"]').count(),
    ).toBe(1);
    await reload(p);
    expect(await doneNow(p)).toEqual([]);
    await p.context().close();
    await finishAgain("builder");
  }, 60_000);

  it("the server is told every agent, more than 16 too", async () => {
    if (skip()) return;
    await finishAgain("scribe");
    const p = await open("/agents?ws=north");
    expect(await doneNow(p)).toContain(ag.scribe.sid);
    const agents = [
      ...Array.from({ length: 16 }, (_, n) => `filler-${n}`),
      ag.scribe.id,
    ];
    const marked = p.waitForResponse(
      (r) =>
        r.url().includes("/api/notifications/looking") &&
        (r.request().postData() ?? "").includes(ag.scribe.id),
    );
    await p.evaluate(
      `import("/agents-rows.js").then((m) => m.sayLooking(${JSON.stringify(agents)}))`,
    );
    await marked;
    await reload(p);
    expect(await doneNow(p)).not.toContain(ag.scribe.sid);
    await p.context().close();
  }, 60_000);

  it("an agent that finished again before the toast goes is not told as seen", async () => {
    if (skip()) return;
    await finishAgain("builder");
    await finishAgain("scribe");
    const p = await open("/agents?ws=north");
    const sent: string[] = [];
    p.on("request", (r) => {
      if (!r.url().includes("/api/notifications/looking")) return;
      sent.push(...((r.postDataJSON() as { agents?: string[] }).agents ?? []));
    });
    await press(p);
    await p.locator("[data-toast]").hover();
    await finishAgain("builder");
    await p.waitForSelector(
      `#agl [data-band="done"] button[data-id="${ag.builder.sid}"]`,
      { timeout: 10_000 },
    );
    const told = p.waitForResponse(
      (r) =>
        r.url().includes("/api/notifications/looking") &&
        (r.request().postData() ?? "").includes(ag.scribe.id),
    );
    await p.locator('[data-toast] [data-toast-btn="close"]').click();
    await told;
    expect(sent).toContain(ag.scribe.id);
    expect(sent).not.toContain(ag.builder.id);
    await p.context().close();
  }, 60_000);

  it("the My order header has the button too", async () => {
    if (skip()) return;
    await finishAgain("builder");
    const p = await open("/agents?ws=north", 1280, "mine");
    await press(p, "mine");
    await p.locator('[data-toast] [data-toast-btn="undo"]').click();
    await p.context().close();
  }, 60_000);
});
