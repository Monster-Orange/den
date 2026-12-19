import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { loadPty } from "../../../src/sessions/pty.js";
import { claudeSlug } from "../../../src/shared/agents/conversations.js";
import {
  hubSkillsKey,
  keepHubBlob,
  writeHubSkills,
  type HubSkill,
} from "../../../src/shared/agents/hub-skills-store.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const HUB = "https://hub.example.test";
const OLD = "1a2b3c4d-0000-4000-8000-00000000aaaa";
const PTY = loadPty().available;
const OFFERED = "**/api/hub/skills/offered**";
let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let latest = "";

function skill(name: string, more: Partial<HubSkill> = {}): HubSkill {
  const key = hubSkillsKey(HUB);
  const sha256 = createHash("sha256").update(name).digest("hex");
  keepHubBlob(s!.stateDir, key, sha256, Buffer.from(name));
  return {
    pack: "acme",
    name,
    version: 1,
    draft: false,
    description: `Does ${name} work`,
    hasCode: false,
    codeHash: null,
    from: [{ kind: "company" }],
    files: [{ path: "SKILL.md", sha256, bytes: name.length, code: false }],
    key,
    ...more,
  };
}

function conversation(cwd: string, id: string, title: string) {
  const home = path.dirname(s!.stateDir);
  const dir = path.join(home, ".claude", "projects", claudeSlug(cwd));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  fs.writeFileSync(
    file,
    `${JSON.stringify({ type: "user", cwd, message: { content: title } })}\n`,
  );
  const t = new Date(Date.now() - 30 * 60_000);
  fs.utimesSync(file, t, t);
}

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: `agents:\n  max_concurrent: 8\nhub:\n  url: ${HUB}\n  skills: true\n`,
  });
  writeHubSkills(s.stateDir, {
    skills: [skill("notes"), skill("tidy"), skill("deploy", { hasCode: true })],
    onlyPersonas: [],
  });
  conversation(s.wsDir("north"), OLD, "Tidy the docs");
  const log = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = log.map((c) => c.version).find(Boolean) ?? "";
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function page(url: string, before?: (p: Page) => Promise<void>) {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      return;
    }
  }, latest);
  const p = await ctx.newPage();
  await before?.(p);
  await p.goto(`${s!.base}${url}`);
  return p;
}

const asked = (p: Page) => {
  const urls: string[] = [];
  p.on("request", (r) => {
    if (r.url().includes("/api/hub/skills/offered")) urls.push(r.url());
  });
  return urls;
};

const frames = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

const rows = (p: Page) => p.$$("#ag-skills [data-skill]");

const ids = (p: Page, sel: string) =>
  p.$$eval(sel, (es) => es.map((e) => (e as HTMLInputElement).dataset.skill));

const sentTo = (p: Page, url: string) =>
  new Promise<{ skillsOff?: string[]; persona?: string }>((resolve) => {
    void p.route(url, async (route) => {
      resolve(JSON.parse(route.request().postData() ?? "{}"));
      await route.abort();
    });
  });

describe("2838: the Skills field in Change persona and Bring in", () => {
  it("Change persona shows the agent's own choice, and sends the new one with the change", async () => {
    if (!browser || !PTY) return;
    const p = await page("/agents?ws=north");
    await p.waitForSelector("#ag-start-more");
    const started = (await p.evaluate(() =>
      (
        window as unknown as {
          denShell: {
            api(method: string, url: string, body: unknown): Promise<unknown>;
          };
        }
      ).denShell.api("POST", "/api/workspaces/north/agents", {
        persona: "reviewer",
        id: "fresh-1",
        runtime: "den-claude",
        skillsOff: ["acme:tidy"],
      }),
    )) as { agent: { sessionId: string } };
    const sid = started.agent.sessionId;
    const pty = s!.made[s!.made.length - 1];
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(143), 5);
    };
    await p.goto(`${s!.base}/agents?ws=north&open=${sid}`);
    const more = `.pane[data-id="${sid}"] [data-act="more"]`;
    await p.waitForSelector(more);
    await p.click(more);
    await p.getByRole("menuitem", { name: "Change persona" }).click();
    await p.waitForSelector("#ag-dlg[open]");
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    expect(await ids(p, "#ag-skills [data-skill]")).toEqual([
      "acme:notes",
      "acme:tidy",
      "acme:deploy",
    ]);
    expect(await ids(p, "#ag-skills [data-skill]:checked")).toEqual([
      "acme:notes",
    ]);
    expect(await ids(p, "#ag-skills [data-skill]:disabled")).toEqual([
      "acme:deploy",
    ]);
    expect(await p.isDisabled("#ag-go")).toBe(true);
    await p.click('#ag-persona [data-pid="planner"]');
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    expect(await ids(p, "#ag-skills [data-skill]:checked")).toEqual([
      "acme:notes",
    ]);
    await p.click('#ag-persona [data-pid="reviewer"]');
    expect(await p.isDisabled("#ag-go")).toBe(true);
    await p.check('#ag-skills [data-skill="acme:tidy"]');
    await p.uncheck('#ag-skills [data-skill="acme:notes"]');
    expect(await p.isDisabled("#ag-go")).toBe(false);
    const sent = sentTo(p, "**/api/workspaces/north/agents/fresh-1/persona");
    await p.click("#ag-go");
    expect(await sent).toEqual({
      persona: "reviewer",
      skillsOff: ["acme:notes"],
    });
    await p.context().close();
  });

  it("Bring in shows the field and sends the unticked skills with the new agent", async () => {
    if (!browser || !PTY) return;
    const p = await page("/agents?ws=north");
    await p.waitForSelector("#ag-start-more");
    await p.click("#ag-start-more");
    await p.click('[role="menuitem"][data-i="0"]');
    await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
    await p.waitForSelector(`#ag-conv [data-cid="${OLD}"]`);
    await p.click(`#ag-conv [data-cid="${OLD}"]`);
    await p.click('#ag-persona [data-pid="planner"]');
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    expect(await ids(p, "#ag-skills [data-skill]:checked")).toEqual([
      "acme:notes",
      "acme:tidy",
    ]);
    expect(await ids(p, "#ag-skills [data-skill]:disabled")).toEqual([
      "acme:deploy",
    ]);
    await p.uncheck('#ag-skills [data-skill="acme:tidy"]');
    const sent = sentTo(
      p,
      `**/api/workspaces/north/conversations/${OLD}/import`,
    );
    await p.click("#ag-go");
    expect(await sent).toMatchObject({
      persona: "planner",
      skillsOff: ["acme:tidy"],
    });
    await p.context().close();
  });

  it("Bring in with every skill ticked sends no skillsOff", async () => {
    if (!browser || !PTY) return;
    const p = await page("/agents?ws=north");
    await p.waitForSelector("#ag-start-more");
    await p.click("#ag-start-more");
    await p.click('[role="menuitem"][data-i="0"]');
    await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
    await p.click('#ag-persona [data-pid="planner"]');
    await p.click(`#ag-conv [data-cid="${OLD}"]`);
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    const sent = sentTo(
      p,
      `**/api/workspaces/north/conversations/${OLD}/import`,
    );
    await p.click("#ag-go");
    expect(Object.keys(await sent)).not.toContain("skillsOff");
    await p.context().close();
  });
});

describe("2763: a failed ask for skills", () => {
  const failFirst = (persona: string, hold?: Promise<void>) => {
    let n = 0;
    return async (p: Page) => {
      await p.route(OFFERED, async (route) => {
        const mine = route.request().url().includes(`persona=${persona}`);
        if (!mine || n++ > 0) return route.continue();
        if (hold) await hold;
        return route.fulfill({ status: 500, json: { ok: false } });
      });
    };
  };

  it("a late failure does not clear the newer list", async () => {
    if (!browser || !PTY) return;
    let release = () => {};
    const hold = new Promise<void>((r) => {
      release = r;
    });
    const p = await page(
      "/agents?ws=north&start=1",
      failFirst("planner", hold),
    );
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    await p.click('#ag-persona [data-pid="planner"]');
    await p.click('#ag-persona [data-pid="be-dev"]');
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    const late = p.waitForResponse((r) => r.status() === 500);
    release();
    await late;
    await frames(p);
    expect(await p.isVisible("#ag-skills")).toBe(true);
    expect(await rows(p)).toHaveLength(3);
    await p.context().close();
  });

  it("the same choice can be asked for again after a failure", async () => {
    if (!browser || !PTY) return;
    const p = await page("/agents?ws=north&start=1", failFirst("planner"));
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    const urls = asked(p);
    const failed = p.waitForResponse((r) => r.status() === 500);
    await p.click('#ag-persona [data-pid="planner"]');
    await failed;
    await frames(p);
    expect(await p.isVisible("#ag-skills")).toBe(false);
    await p.click('#ag-persona [data-pid="planner"]');
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    expect(urls.filter((u) => u.includes("persona=planner"))).toHaveLength(2);
    await p.context().close();
  });
});
