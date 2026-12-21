import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { loadPty } from "../../../src/sessions/pty.js";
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
const SHOTS = process.env.DEN_SKILLS_SHOTS;
const PTY = loadPty().available;
let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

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

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: `hub:\n  url: ${HUB}\n  skills: true\n`,
    bins: { codex: "codex-cli 0.50.0", agy: "antigravity 1.0.0" },
  });
  writeHubSkills(s.stateDir, {
    skills: [
      skill("notes"),
      skill("tidy", {
        from: [{ kind: "project", name: "Website", workspaces: ["north"] }],
      }),
      skill("deploy", { hasCode: true }),
    ],
    onlyPersonas: [],
  });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(width: number, dark = false): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width > 600 ? 900 : 844 },
    reducedMotion: "reduce",
    colorScheme: dark ? "dark" : "light",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  const p = await ctx.newPage();
  await p.goto(`${s!.base}/agents?ws=north&start=1`);
  await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
  await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
  return p;
}

const showSkills = (p: Page) =>
  p.evaluate(() =>
    document.querySelector("#ag-skills")!.scrollIntoView({ block: "start" }),
  );

const ids = (p: Page, sel: string) =>
  p.$$eval(sel, (es) => es.map((e) => (e as HTMLInputElement).dataset.skill));

describe("2763: the Skills field in Start agent", () => {
  it("lists offered skills, ticked; the one with code is held and not tickable", async () => {
    if (!browser || !PTY) return;
    const p = await open(1280);
    expect(await ids(p, "#ag-skills [data-skill]")).toEqual([
      "acme:notes",
      "acme:tidy",
      "acme:deploy",
    ]);
    expect(await ids(p, "#ag-skills [data-skill]:checked")).toEqual([
      "acme:notes",
      "acme:tidy",
    ]);
    expect(await ids(p, "#ag-skills [data-skill]:disabled")).toEqual([
      "acme:deploy",
    ]);
    expect(await p.$("#ag-skills [data-skills-note]")).not.toBeNull();
    if (SHOTS) {
      for (const dark of [false, true])
        for (const w of [1280, 390]) {
          const q = await open(w, dark);
          await showSkills(q);
          await q.screenshot({
            path: path.join(
              SHOTS,
              `skills-${w}-${dark ? "dark" : "light"}.png`,
            ),
          });
          await q.context().close();
        }
    }
    await p.context().close();
  });

  it("a Plain shell has no persona, so nothing is asked and the field hides", async () => {
    if (!browser || !PTY) return;
    const p = await open(1280);
    const asked: string[] = [];
    p.on("request", (r) => {
      if (r.url().includes("/api/hub/skills/offered")) asked.push(r.url());
    });
    const failed: string[] = [];
    p.on("response", (r) => {
      if (r.status() >= 400) failed.push(r.url());
    });
    await p.click('#ag-persona [data-pid=":plain"]');
    await p.waitForSelector("#ag-skills", { state: "hidden" });
    await p.click('#ag-persona [data-pid="planner"]');
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("persona=planner");
    expect(failed).toEqual([]);
    await p.context().close();
  });

  it("a Plain shell leaves no Skills heading or note behind", async () => {
    if (!browser || !PTY) return;
    for (const dark of [false, true])
      for (const w of [1280, 390]) {
        const p = await open(w, dark);
        await p.click('#ag-persona [data-pid=":plain"]');
        await p.waitForSelector("#ag-skills", { state: "hidden" });
        expect(await p.isVisible("#ag-skills [data-skills-note]")).toBe(false);
        expect(await p.isVisible("#ag-skills")).toBe(false);
        await p.evaluate(() =>
          document
            .querySelector('#ag-persona [data-pid=":plain"]')!
            .scrollIntoView({ block: "center" }),
        );
        if (SHOTS)
          await p.screenshot({
            path: path.join(
              SHOTS,
              `skills-plain-${w}-${dark ? "dark" : "light"}.png`,
            ),
          });
        await p.context().close();
      }
  });

  it("an unticked skill goes into the start request as an id", async () => {
    if (!browser || !PTY) return;
    const p = await open(1280);
    const sent = new Promise<{ skillsOff?: string[] }>((resolve) => {
      void p.route("**/api/workspaces/north/agents", async (route) => {
        resolve(JSON.parse(route.request().postData() ?? "{}"));
        await route.abort();
      });
    });
    await p.uncheck('#ag-skills [data-skill="acme:tidy"]');
    await p.click("#ag-go");
    const body = await sent;
    expect(body.skillsOff).toEqual(["acme:tidy"]);
    await p.context().close();
  });

  it("Codex gets Hub skills, so it lists them and shows no not-used note", async () => {
    if (!browser || !PTY) return;
    const p = await open(1280);
    await p.evaluate(() => {
      const sel = document.querySelector("#ag-runtime") as HTMLSelectElement;
      sel.value = "codex";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await p.waitForSelector("#ag-skills:not([hidden]) [data-skill]");
    expect(await p.$$("#ag-skills [data-skills-runtime]")).toHaveLength(0);
    expect((await p.$$("#ag-skills [data-skill]")).length).toBeGreaterThan(0);
    await p.context().close();
  });

  it("a runtime that gets no skills says so and lists none", async () => {
    if (!browser || !PTY) return;
    for (const dark of [false, true])
      for (const w of [1280, 390]) {
        const p = await open(w, dark);
        await p.evaluate(() => {
          const sel = document.querySelector(
            "#ag-runtime",
          ) as HTMLSelectElement;
          sel.value = "antigravity";
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await p.waitForSelector("#ag-skills [data-skills-runtime]");
        expect(await p.$$("#ag-skills [data-skill]")).toHaveLength(0);
        await showSkills(p);
        if (SHOTS)
          await p.screenshot({
            path: path.join(
              SHOTS,
              `skills-notused-${w}-${dark ? "dark" : "light"}.png`,
            ),
          });
        await p.context().close();
      }
  });
});
