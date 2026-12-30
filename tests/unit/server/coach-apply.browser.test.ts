import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const errors: string[] = [];

const W = {
  from: "2026-11-15T12:00:00.000Z",
  to: "2026-11-22T12:00:00.000Z",
  days: 7,
};
const ID = "subagent_opus:opus-agent";

function seed(stateDir: string, persona: string) {
  const dir = path.join(stateDir, "personas");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${persona}.md`),
    [
      "---",
      `name: ${persona}`,
      "display_name: Builder",
      "role: sde",
      "category: engineering",
      "description: Builds.",
      "runtime: den-claude",
      "model_version: latest",
      "permission_mode: ask",
      "---",
      "",
      "x-build",
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  const latest = path.join(stateDir, "coach", "latest.json");
  fs.mkdirSync(path.dirname(latest), { recursive: true });
  fs.writeFileSync(
    latest,
    JSON.stringify({
      version: 1,
      ranAt: W.to,
      window: W,
      agents: [],
      totals: { calls: 0, output_M: 0, compactions: 0 },
      totalsPerDay: {},
      cost: { model: null, tokens: 0 },
      findings: [
        {
          id: ID,
          kind: "subagent_opus",
          agent: "opus-agent",
          workspace: "local",
          title: "t",
          evidence: { subagent_opus_pct: 87, subagent_calls: 140 },
          proposal: "p",
          window: W,
          persona,
        },
      ],
    }),
    { mode: 0o600 },
  );
  fs.rmSync(path.join(stateDir, "coach", "applies.json"), { force: true });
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
    fresh: true,
    distYml: "agents:\n  coach:\n    enabled: true",
  });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(width: number, persona: string) {
  seed(s!.stateDir, persona);
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    ...(width < 600 ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  let release!: () => void;
  const gate = new Promise<void>((ok) => (release = ok));
  await p.route("**/api/coach/apply", async (r: Route) => {
    await gate;
    await r.continue();
  });
  await signInPage(p, s!.stateDir, s!.base, "/server-agent?tab=coach");
  await p.waitForSelector("[data-finding]", { timeout: 20_000 });
  return { p, release };
}

async function under44(p: Page, sel: string) {
  return p.evaluate((q) => {
    const out: string[] = [];
    for (const root of document.querySelectorAll(q))
      for (const el of root.querySelectorAll("button, a, [role=button]")) {
        const b = el.getBoundingClientRect();
        if (b.width && b.height && b.height < 44)
          out.push(`${el.textContent?.trim()} ${b.height}`);
      }
    return out;
  }, sel);
}

describe("Coach Apply", () => {
  for (const width of [1440, 390])
    it(`at ${width}: Undo stays after a person's edit; an edited added line is refused with a link to that persona (issue 3502)`, async () => {
      if (!browser) return;
      const persona = `edited-${width}`;
      const { p, release } = await open(width, persona);
      release();
      const scope = `[data-finding]`;
      await p.locator(`${scope} [data-act="improve"]`).click();
      await p.locator('#co-improve [value="ok"]').click();
      await p
        .locator(`${scope} [data-apply-state="applied"]`)
        .waitFor({ timeout: 15_000 });
      const coach = path.join(s!.stateDir, "coach");
      const applies = path.join(coach, "applies.json");
      const links = JSON.parse(fs.readFileSync(applies, "utf-8"));
      links[ID].was = 40;
      fs.writeFileSync(applies, JSON.stringify(links));
      const latest = path.join(coach, "latest.json");
      const report = JSON.parse(fs.readFileSync(latest, "utf-8"));
      report.ranAt = new Date(Date.now() + 60_000).toISOString();
      fs.writeFileSync(latest, JSON.stringify(report));
      const undo = p.locator(`${scope} [data-act="coach-unapply"]`);
      links[ID].was = 99;
      fs.writeFileSync(applies, JSON.stringify(links));
      await p.reload();
      await undo.waitFor({ timeout: 20_000 });
      const better = p.locator(`${scope} [data-improved]`);
      await better.waitFor();
      expect(
        await better.evaluate((el) => el.classList.contains("cp-worse")),
      ).toBe(false);
      links[ID].was = 40;
      fs.writeFileSync(applies, JSON.stringify(links));
      await p.reload();
      await undo.waitFor({ timeout: 20_000 });
      const file = path.join(s!.stateDir, "personas", `${persona}.md`);
      const edited = fs
        .readFileSync(file, "utf-8")
        .replace("subagent_model: sonnet", "subagent_model: haiku");
      fs.writeFileSync(file, edited);
      await p.reload();
      await undo.waitFor({ timeout: 20_000 });
      await p.locator(`${scope} [data-improved]`).waitFor();
      const shots = process.env.SHOTS_DIR;
      const shoot = async (name: string) => {
        if (!shots) return;
        for (const theme of ["light", "dark"] as const) {
          await p.emulateMedia({ colorScheme: theme });
          await undo.scrollIntoViewIfNeeded();
          await p.screenshot({
            path: `${shots}/${name}-${width}-${theme}.png`,
          });
        }
      };
      const line = p.locator(`${scope} [data-improved]`);
      const look = () =>
        line.evaluate((el) => {
          const rgb = (v: string) =>
            v
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number);
          const lum = (v: string) => {
            const [r, g, b] = rgb(v).map((n) => {
              const c = n / 255;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const probe = document.createElement("i");
          el.append(probe);
          const token = (name: string) => {
            probe.style.color = `var(${name})`;
            return getComputedStyle(probe).color;
          };
          const [warn, ok] = [token("--warn"), token("--ok")];
          probe.remove();
          let back: Element | null = el;
          while (
            back &&
            /rgba\(.*, 0\)|transparent/.test(
              getComputedStyle(back).backgroundColor,
            )
          )
            back = back.parentElement;
          const color = getComputedStyle(el).color;
          const [hi, lo] = [
            lum(color),
            lum(getComputedStyle(back!).backgroundColor),
          ].sort((x, y) => y - x);
          return {
            worse: el.classList.contains("cp-worse"),
            is: color === warn ? "warn" : color === ok ? "ok" : color,
            contrast: (hi! + 0.05) / (lo! + 0.05),
          };
        });
      for (const theme of ["light", "dark"] as const) {
        await p.emulateMedia({ colorScheme: theme });
        const got = await look();
        expect([got.worse, got.is]).toEqual([true, "warn"]);
        expect(got.contrast).toBeGreaterThanOrEqual(4.5);
      }
      await shoot("worse");
      await undo.click();
      const note = p.locator(`${scope} [data-note="coach-undo-refused"]`);
      await note.waitFor({ timeout: 15_000 });
      expect(fs.readFileSync(file, "utf-8")).toBe(edited);
      if (width < 600) expect(await under44(p, scope)).toEqual([]);
      const link = note.getByRole("link");
      expect(await link.getAttribute("href")).toBe(
        `/settings?persona=${persona}&personaIn=local#agents.personas`,
      );
      await shoot("refused");
      const old = JSON.parse(fs.readFileSync(applies, "utf-8"));
      old[ID].undo.before = null;
      delete old[ID].undo.seed;
      fs.writeFileSync(applies, JSON.stringify(old));
      const refusedAs = async (code: string) => {
        await p.reload();
        await undo.click();
        await p
          .locator(`${scope} [data-code="${code}"]`)
          .waitFor({ timeout: 15_000 });
      };
      await refusedAs("changed_since");
      const coachs = fs
        .readFileSync(file, "utf-8")
        .replace("subagent_model: haiku", "subagent_model: sonnet")
        .concat("\nx-mine\n");
      fs.writeFileSync(file, coachs);
      await refusedAs("cant_rebuild");
      expect(fs.readFileSync(file, "utf-8")).toBe(coachs);
      if (width < 600) expect(await under44(p, scope)).toEqual([]);
      expect(
        await p.locator(`${scope} [data-lines="change"]`).textContent(),
      ).toBe("subagent_model: sonnet");
      await shoot("lost");
      await link.click();
      await p.waitForFunction(
        () =>
          [...document.querySelectorAll("dialog[open] textarea")].some((x) =>
            (x as HTMLTextAreaElement).value.includes("x-build"),
          ),
        undefined,
        { timeout: 20_000 },
      );
      expect(
        await p.evaluate(() =>
          [...document.querySelectorAll("dialog[open] input")].some(
            (x) => (x as HTMLInputElement).value === "Builder",
          ),
        ),
      ).toBe(true);
      expect(new URL(p.url()).searchParams.has("persona")).toBe(false);
      if (shots) await p.screenshot({ path: `${shots}/persona-${width}.png` });
      await p.context().close();
    }, 60_000);

  for (const width of [1440, 390])
    it(`at ${width}: one press applies, nothing waits in the bell, and Undo puts it back`, async () => {
      if (!browser) return;
      const persona = `opus-user-${width}`;
      const { p, release } = await open(width, persona);
      const scope = `[data-finding]`;
      const apply = p.locator(`${scope} [data-act="improve"]`);
      await expect(apply.textContent()).resolves.toBe("Improve");
      if (width < 600) expect(await under44(p, scope)).toEqual([]);
      const file = path.join(s!.stateDir, "personas", `${persona}.md`);
      const before = fs.readFileSync(file, "utf-8");
      await apply.click();
      await p.waitForSelector("#co-improve [data-will] li");
      expect(
        await p.evaluate(() => {
          const band = document.querySelector("#co-improve [data-will]")!;
          const list = band.querySelector("ul")!;
          const was = list.innerHTML;
          list.innerHTML = "";
          const empty = getComputedStyle(band).display;
          list.innerHTML = was;
          const rules = document.createElement("ul");
          rules.className = "co-rules";
          band.parentElement!.append(rules);
          const border = getComputedStyle(rules).borderTopStyle;
          rules.remove();
          const box = document.createElement("label");
          box.className = "co-grant";
          box.innerHTML = '<input type="checkbox">';
          band.parentElement!.append(box);
          const drawn = getComputedStyle(box.querySelector("input")!);
          const own = `${drawn.appearance} ${drawn.borderTopStyle}`;
          box.remove();
          return [empty, border, own];
        }),
      ).toEqual(["none", "solid", "none solid"]);
      await p.locator('#co-improve [value="ok"]').click();
      await expect(apply.getAttribute("aria-busy")).resolves.toBe("true");
      expect(await apply.isDisabled()).toBe(true);
      release();
      await p
        .locator(`${scope} [data-apply-state="applied"]`)
        .waitFor({ timeout: 15_000 });
      expect(fs.readFileSync(file, "utf-8")).toMatch(
        /^subagent_model: sonnet$/m,
      );
      expect(await p.locator(`${scope} [data-act="coach-bell"]`).count()).toBe(
        0,
      );
      if (width < 600) expect(await under44(p, scope)).toEqual([]);
      await p.locator(`${scope} [data-act="coach-unapply"]`).click();
      await apply.waitFor({ timeout: 15_000 });
      expect(fs.readFileSync(file, "utf-8")).toBe(before);
      const doc = await p.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
      expect(doc.sw).toBeLessThanOrEqual(doc.cw);
      expect(errors).toEqual([]);
      await p.context().close();
    }, 90_000);
});
