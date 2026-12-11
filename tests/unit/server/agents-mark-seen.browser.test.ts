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
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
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
      (await bands(p)).some(([b, ids]) => b !== "done" && ids.includes(ag.builder.sid)),
    ).toBe(true);
    await p.locator('[data-toast] [data-toast-btn="undo"]').click();
    await p.waitForSelector('#agl [data-band="done"]', { timeout: 10_000 });
    expect(await doneIds()).toEqual([ag.builder.sid]);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);
});
