import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { kitT } from "../../../packages/den-ui/src/strings.js";
import { HANDOFF_QUEUED_FILE } from "../../../src/agents/handoff-queue.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  readRotation,
  writeRotation,
} from "../../../src/shared/agents/rotation.js";
import {
  readRotateFile,
  setRotateValue,
} from "../../../src/shared/agents/rotate-settings.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  openSettingRow,
  footerSaved,
  pressFooterSave,
  settledPane,
} from "./helpers/settings-popup.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let sessionId = "";
const TOKEN = "88888888-8888-4888-8888-888888888888";
const files = () => path.join(s!.stateDir, "agent-files", "scout");

function due(): void {
  writeRotation(files(), {
    conversation: TOKEN,
    compactions: 3,
    after: 3,
    due: "compactions",
  });
}

function seedScout(persona: string, session: string) {
  s!.seed({
    id: "scout",
    persona,
    runtime: "den-claude",
    workspace: "north",
    resumeToken: TOKEN,
    session: { backend: "den-pty", id: session },
    sessionName: "acme-north:scout",
  });
  midTurn();
}

function midTurn(): void {
  const dir = path.join(s!.tmp, "home", ".claude", "projects", "-seeded");
  const line = {
    type: "assistant",
    message: { stop_reason: "tool_use", content: [] },
  };
  fs.writeFileSync(
    path.join(dir, `${TOKEN}.jsonl`),
    `${JSON.stringify(line)}\n`,
  );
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
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:scout",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  sessionId = info.ref.id;
  seedScout("builder", info.ref.id);
  fs.mkdirSync(files(), { recursive: true });
  due();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

async function open(
  width: number,
  url = `/agents?ws=north&open=${sessionId}&layout=tabs`,
) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  const latest =
    (
      (await (await fetch(`${s!.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, latest);
  const p: Page = await ctx.newPage();
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await signInPage(p, s!.stateDir, s!.base, url);
  return { p, errors };
}

const row = (p: Page) => p.locator('#agl .agst[data-agent="scout"]');
const acts = (p: Page) =>
  row(p)
    .locator(".agacts [data-act]")
    .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.act));
const ROT = "agents.rotation";
const SCOUT = "Scout the builder";
const rot = (p: Page, part: string) =>
  p.locator(`dialog[open] [data-entry="${ROT}|${part}"]`);
const overrides = (p: Page) =>
  rot(p, "overrides")
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((li) => ({
        name: li.querySelector("[title]")?.getAttribute("title") ?? "",
        text: (li.textContent ?? "").replace(/\s+/g, " ").trim(),
      })),
    );
async function openRotation(width: number) {
  const o = await open(width, "/");
  await openSettingRow(o.p, s!.base, ROT);
  await rot(o.p, "for").waitFor({ timeout: 20_000 });
  return o;
}
async function chooseFor(p: Page, typed: string) {
  const picker = rot(p, "for");
  await picker.getByRole("button", { name: "Choose Add override" }).focus();
  await p.keyboard.press("Enter");
  await p.keyboard.type(typed);
  return picker;
}
const hScroll = (p: Page) =>
  p.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

describe("a due agent's callout (D28)", () => {
  for (const [width, layout] of [
    [1280, "tabs"],
    [375, "tabs"],
    [375, "focus"],
  ] as const)
    it(`running, auto: says what Den does, with its buttons, on the row and in the pane bar (${width} px, ${layout})`, async () => {
      if (!browser) return;
      due();
      const { p, errors } = await open(
        width,
        `/agents?ws=north&open=${sessionId}&layout=${layout}`,
      );
      await row(p).waitFor({ timeout: 20_000 });
      expect(await row(p).getAttribute("data-state")).toBe("running");
      expect(
        (await row(p).locator("[data-rot-msg]").textContent())?.trim(),
      ).toBe(
        "Due (3 compactions). Den asks it for its handoff when it is idle, then relaunches it.",
      );
      expect(
        (await row(p).locator("[data-rot-from]").textContent())?.trim(),
      ).toBe(
        "Rotates after 3 compactions (default); when due: relaunch by itself (default)",
      );
      expect(await acts(p)).toEqual(["relaunch", "rot-write", "rot-keep"]);
      expect(await row(p).locator("[data-rot-never]").count()).toBe(1);
      expect(
        await row(p).locator("[data-rot-settings]").getAttribute("href"),
      ).toBe("/settings?q=rotation#agents");
      const bar = p.locator(`.pane[data-id="${sessionId}"] [data-rot-bar]`);
      await bar.waitFor({ timeout: 10_000 });
      expect(
        await bar
          .locator("[data-act]")
          .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.act)),
      ).toEqual(["relaunch", "rot-write", "rot-keep"]);
      if (width === 375)
        expect(
          await p
            .locator(`.pane[data-id="${sessionId}"] .bar2`)
            .evaluate(
              (b) =>
                b.querySelector("[data-rot-bar]")!.getBoundingClientRect()
                  .top >=
                b.querySelector(".x")!.getBoundingClientRect().bottom - 1,
            ),
        ).toBe(true);
      expect(
        await p.locator(`.pane[data-id="${sessionId}"] .bar2`).evaluate((b) => {
          const box = (e: Element) => e.getBoundingClientRect();
          const hit = (a: DOMRect, c: DOMRect) =>
            a.left < c.right &&
            c.left < a.right &&
            a.top < c.bottom &&
            c.top < a.bottom;
          const rot = [...b.querySelectorAll("[data-rot-bar] button")];
          const rest = [...b.querySelectorAll("button")].filter(
            (x) => !x.closest("[data-rot-bar]"),
          );
          return rot.flatMap((r) =>
            rest
              .filter((o) => hit(box(r), box(o)))
              .map(
                (o) =>
                  `${r.textContent?.trim()} / ${o.getAttribute("aria-label") ?? o.textContent?.trim()}`,
              ),
          );
        }),
      ).toEqual([]);
      for (const b of await row(p).locator(".agacts button").all())
        expect(await b.isVisible()).toBe(true);
      expect(await hScroll(p)).toBe(false);
      expect(errors).toEqual([]);
      await p.context().close();
    }, 60_000);

  it("one compaction: the from line says compaction; a fallen-back agent with a bad handoff says so", async () => {
    if (!browser) return;
    writeRotation(files(), {
      conversation: TOKEN,
      compactions: 1,
      after: 1,
      due: "compactions",
      asked: 2,
      fellBack: true,
    });
    setRotateValue(s!.stateDir, "agent", "scout", "after_compactions", 1);
    fs.writeFileSync(path.join(files(), "handoff.md"), "## Objective\n");
    const { p, errors } = await open(1280);
    await row(p).waitFor({ timeout: 20_000 });
    expect(
      (await row(p).locator("[data-rot-from]").textContent())?.trim(),
    ).toBe(
      "Rotates after 1 compaction (agent scout); when due: relaunch by itself (default)",
    );
    expect((await row(p).locator("[data-rot-msg]").textContent())?.trim()).toBe(
      "Due (1 compaction). Its handoff still fails the check after 2 asks.",
    );
    expect(errors).toEqual([]);
    await p.context().close();
    fs.rmSync(path.join(files(), "handoff.md"), { force: true });
    setRotateValue(
      s!.stateDir,
      "agent",
      "scout",
      "after_compactions",
      undefined,
    );
  }, 60_000);

  it("ask: says it has no handoff; Keep with don't ask again resets it and sets never", async () => {
    if (!browser) return;
    due();
    setRotateValue(s!.stateDir, "install", undefined, "on_due", "ask");
    const { p, errors } = await open(1280);
    await row(p).waitFor({ timeout: 20_000 });
    expect((await row(p).locator("[data-rot-msg]").textContent())?.trim()).toBe(
      "Due (3 compactions). It has no handoff yet.",
    );
    await row(p).locator("[data-rot-never]").check();
    const res = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/workspaces/north/agents/scout/keep",
    );
    await row(p)
      .getByRole("button", { name: "Keep scout's conversation" })
      .click();
    expect((await res).status()).toBe(200);
    await p.locator('#agl .agst[data-agent="scout"]').waitFor({
      state: "detached",
      timeout: 10_000,
    });
    expect(readRotation(files())?.compactions).toBe(0);
    expect(readRotateFile(s!.stateDir).overrides?.agent?.scout).toEqual({
      after_compactions: "never",
    });
    expect(errors).toEqual([]);
    await p.context().close();
    setRotateValue(
      s!.stateDir,
      "agent",
      "scout",
      "after_compactions",
      undefined,
    );
    setRotateValue(s!.stateDir, "install", undefined, "on_due", undefined);
  }, 60_000);

  it("off: no callout", async () => {
    if (!browser) return;
    due();
    setRotateValue(s!.stateDir, "agent", "scout", "on_due", "off");
    const { p } = await open(1280);
    await p.waitForSelector("#agl:not([aria-busy]) .agr", { timeout: 20_000 });
    expect(await row(p).count()).toBe(0);
    expect(await p.locator("[data-rot-bar]").count()).toBe(0);
    expect(
      await p
        .locator(
          '#agl .agr[data-agent="scout"] .agrot, #agl .agr[data-agent="scout"] [data-rotation]',
        )
        .count(),
    ).toBe(0);
    expect(await p.locator("#agl").textContent()).not.toMatch(/Handoff due/);
    await p.context().close();
    setRotateValue(s!.stateDir, "agent", "scout", "on_due", undefined);
  }, 60_000);

  it("never plus context over the limit: the reason is context_size, with compaction off and the limit stated (issue 2488)", async () => {
    if (!browser) return;
    seedScout("planner", sessionId);
    setRotateValue(s!.stateDir, "agent", "scout", "after_compactions", "never");
    writeRotation(files(), {
      conversation: TOKEN,
      compactions: 13,
      after: 0,
      due: "context",
    });
    const { p, errors } = await open(1280);
    await row(p).waitFor({ timeout: 20_000 });
    expect(
      await row(p).locator("[data-rot-reason]").getAttribute("data-rot-reason"),
    ).toBe("context_size");
    expect(
      await row(p).locator("[data-rot-from]").getAttribute("data-compaction"),
    ).toBe("off");
    expect(
      await row(p)
        .locator("[data-rot-context]")
        .getAttribute("data-rot-context"),
    ).toBe("150000");
    expect(await row(p).locator("[data-rot-msg]").textContent()).not.toContain(
      "13",
    );
    expect(errors).toEqual([]);
    await p.context().close();
    setRotateValue(
      s!.stateDir,
      "agent",
      "scout",
      "after_compactions",
      undefined,
    );
    seedScout("builder", sessionId);
    due();
  }, 60_000);

  it("a queued handoff is one state: steps by id, no primary button, no Write or Keep (issue 2488)", async () => {
    if (!browser) return;
    due();
    const queued = path.join(files(), HANDOFF_QUEUED_FILE);
    fs.writeFileSync(
      queued,
      JSON.stringify({
        relaunch: true,
        at: new Date().toISOString(),
        session: sessionId,
      }),
    );
    const { p, errors } = await open(1280);
    await row(p).waitFor({ timeout: 20_000 });
    const state = row(p).locator("[data-hq-step]");
    expect(await state.getAttribute("data-hq-step")).toBe("waiting");
    expect(
      await row(p)
        .locator("[data-step]")
        .evaluateAll((ls) => ls.map((l) => (l as HTMLElement).dataset.step)),
    ).toEqual(["waiting", "writing", "relaunching", "back"]);
    expect(await acts(p)).toEqual(["relaunch", "hq-cancel"]);
    expect(
      await row(p)
        .locator("button")
        .evaluateAll((bs) => bs.filter((b) => b.classList.contains("primary"))),
    ).toEqual([]);
    expect(
      await row(p)
        .locator('[data-act="rot-write"], [data-act="rot-keep"]')
        .count(),
    ).toBe(0);
    expect(await row(p).locator("[data-rot-msg]").count()).toBe(0);
    expect(errors).toEqual([]);
    await p.context().close();
    fs.rmSync(queued, { force: true });
  }, 60_000);

  it.each([1280, 390])(
    "a queued handoff's steps stand apart, the current one marked (%i px)",
    async (width) => {
      if (!browser) return;
      due();
      const queued = path.join(files(), HANDOFF_QUEUED_FILE);
      fs.writeFileSync(
        queued,
        JSON.stringify({
          relaunch: true,
          at: new Date().toISOString(),
          session: sessionId,
        }),
      );
      const { p } = await open(width);
      await row(p).waitFor({ timeout: 20_000 });
      const steps = await row(p)
        .locator("[data-step]")
        .evaluateAll((ls) =>
          ls.map((l) => {
            const r = l.getBoundingClientRect();
            const look = getComputedStyle(l);
            return {
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
              current: l.getAttribute("aria-current") === "step",
              weight: look.fontWeight,
              numberInside:
                look.listStylePosition === "inside" ||
                look.listStyleType === "none",
            };
          }),
        );
      expect(steps).toHaveLength(4);
      expect(steps.every((x) => x.numberInside)).toBe(true);
      for (const [i, b] of steps.entries()) {
        const a = steps[i - 1];
        if (!a) continue;
        const sameLine = b.top < a.bottom && a.top < b.bottom;
        if (sameLine) expect(b.left - a.right).toBeGreaterThanOrEqual(8);
        else expect(b.top).toBeGreaterThanOrEqual(a.bottom);
      }
      const now = steps.filter((x) => x.current);
      expect(now).toHaveLength(1);
      const other = steps.find((x) => !x.current)!;
      expect(now[0].weight).not.toBe(other.weight);
      expect(await hScroll(p)).toBe(false);
      await p.context().close();
      fs.rmSync(queued, { force: true });
    },
    60_000,
  );

  it("a handoff queued mid-turn: the card says so, and Cancel clears it (issue 2133)", async () => {
    if (!browser) return;
    setRotateValue(s!.stateDir, "agent", "scout", "on_due", "off");
    const queued = path.join(files(), HANDOFF_QUEUED_FILE);
    fs.writeFileSync(
      queued,
      JSON.stringify({
        relaunch: true,
        at: new Date().toISOString(),
        session: sessionId,
      }),
    );
    const { p, errors } = await open(1280);
    await row(p).waitFor({ timeout: 20_000 });
    expect(await row(p).locator("[data-handoff-queued]").count()).toBe(1);
    const res = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname ===
        "/api/workspaces/north/agents/scout/handoff",
    );
    await row(p)
      .getByRole("button", { name: "Cancel scout's queued handoff" })
      .click();
    const r = await res;
    expect(r.status()).toBe(200);
    expect(await r.json()).toMatchObject({ cancelled: true });
    await row(p).waitFor({ state: "detached", timeout: 10_000 });
    expect(fs.existsSync(queued)).toBe(false);
    expect(errors).toEqual([]);
    await p.context().close();
    setRotateValue(s!.stateDir, "agent", "scout", "on_due", undefined);
  }, 60_000);
});

describe("the add override form (D30)", () => {
  for (const width of [1280, 375])
    it(`picks an agent by its name with the keyboard; the table shows names, a gone one greyed (${width} px)`, async () => {
      if (!browser) return;
      fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
      s!.seed({
        id: "scout",
        persona: "builder",
        runtime: "den-claude",
        workspace: "north",
        resumeToken: TOKEN,
        session: { backend: "den-pty", id: sessionId },
        sessionName: "acme-north:scout",
        displayName: SCOUT,
      });
      setRotateValue(s!.stateDir, "agent", "ghost", "on_due", "off");
      const { p, errors } = await openRotation(width);
      const gone = rot(p, "overrides")
        .getByRole("listitem")
        .filter({ has: p.locator('[title="ghost (gone)"]') });
      await gone.waitFor();
      expect(await gone.locator("[title]").getAttribute("title")).toBe(
        "ghost (gone)",
      );
      expect(await gone.textContent()).toContain("When due: Off");
      expect(
        await gone
          .getByRole("button", { name: /^Remove When due for ghost$/ })
          .count(),
      ).toBe(1);

      const saved = p.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/api/agents/rotation" &&
          r.request().method() === "PUT",
      );
      const picker = await chooseFor(p, "scou");
      await p.keyboard.press("ArrowDown");
      const opt = p.locator(":focus");
      expect(await opt.getAttribute("data-label")).toBe(SCOUT);
      expect((await opt.textContent())?.replace(SCOUT, "").trim()).toMatch(
        /^north · /,
      );
      await p.keyboard.press("Enter");
      await picker
        .getByRole("button", { name: "Change Add override" })
        .waitFor({ state: "visible" });
      expect(await picker.innerText()).toContain(SCOUT);
      const due = rot(p, "ov|on_due");
      await due.waitFor();
      expect(await due.isVisible()).toBe(true);
      await due.getByRole("radio", { name: "Ask" }).check();
      expect(
        readRotateFile(s!.stateDir).overrides?.agent?.scout,
      ).toBeUndefined();
      await pressFooterSave(p);
      expect((await saved).status()).toBe(200);
      expect(readRotateFile(s!.stateDir).overrides?.agent?.scout).toEqual({
        on_due: "ask",
      });
      await rot(p, "overrides")
        .locator('[title="Scout the builder (north)"]')
        .waitFor();
      const added = (await overrides(p)).find(
        (o) => o.name === "Scout the builder (north)",
      );
      expect(added?.text).toContain("When due: Ask");
      expect(
        await rot(p, "overrides").getByRole("list").textContent(),
      ).not.toMatch(/\bscout\b/);
      expect(await hScroll(p)).toBe(false);
      expect(errors).toEqual([]);
      await p.context().close();
      fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
    }, 60_000);
});

describe("Settings › Agents › Rotation (D28)", () => {
  for (const width of [1280, 375])
    it(`one footer Save rebuilds the pane once, so a picker opened after it stays (issue 3225) (${width} px)`, async () => {
      if (!browser) return;
      fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
      const { p, errors } = await openRotation(width);
      let reads = 0;
      p.on("request", (r) => {
        const u = new URL(r.url());
        if (u.pathname === "/api/agents/rotation" && r.method() === "GET")
          reads += 1;
      });
      await rot(p, "on_due").getByRole("radio", { name: "Ask" }).check();
      await pressFooterSave(p);
      await rot(p, "on_due").filter({ hasText: "this install" }).waitFor();
      await footerSaved(p, kitT("en", "kit.dn.savedNow"));
      expect(reads).toBe(1);
      const picker = await chooseFor(p, "be-d");
      expect(
        await picker
          .getByRole("group", { name: "Persona", exact: true })
          .getByRole("button", { name: "be-dev" })
          .isVisible(),
      ).toBe(true);
      expect(errors).toEqual([]);
      await p.context().close();
      fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
    }, 60_000);

  for (const width of [1280, 375])
    it(`saves this install's value and an override (${width} px)`, async () => {
      if (!browser) return;
      fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
      const { p, errors } = await openRotation(width);
      const saved = () =>
        p.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === "/api/agents/rotation" &&
            r.request().method() === "PUT",
        );
      let res = saved();
      await rot(p, "on_due").getByRole("radio", { name: "Ask" }).check();
      expect(readRotateFile(s!.stateDir).install?.on_due).toBeUndefined();
      await pressFooterSave(p);
      expect((await res).status()).toBe(200);
      await rot(p, "on_due").filter({ hasText: "this install" }).waitFor();
      const picker = await chooseFor(p, "be-d");
      await picker
        .getByRole("group", { name: "Persona", exact: true })
        .getByRole("button", { name: "be-dev" })
        .click();
      const ov = rot(p, "ov|after_compactions");
      const after = ov.getByRole("textbox", { name: "After compactions" });
      await after.waitFor();
      res = saved();
      await after.fill("5");
      expect(
        readRotateFile(s!.stateDir).overrides?.persona?.["be-dev"],
      ).toBeUndefined();
      await pressFooterSave(p);
      expect((await res).status()).toBe(200);
      await rot(p, "overrides").locator('[title="be-dev"]').waitFor();
      expect(
        await rot(p, "overrides").evaluate((t) => {
          const split: string[] = [];
          const walk = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const text = n.textContent ?? "";
            for (const m of text.matchAll(/\S+/g)) {
              const r = document.createRange();
              r.setStart(n, m.index!);
              r.setEnd(n, m.index! + m[0].length);
              const tops = new Set(
                [...r.getClientRects()]
                  .filter((x) => x.width > 0)
                  .map((x) => Math.round(x.top)),
              );
              if (tops.size > 1) split.push(m[0]);
            }
          }
          return split;
        }),
      ).toEqual([]);
      expect(readRotateFile(s!.stateDir)).toEqual({
        install: { on_due: "ask" },
        overrides: { persona: { "be-dev": { after_compactions: 5 } } },
      });
      res = saved();
      await rot(p, "overrides")
        .getByRole("button", {
          name: "Clear After compactions for be-dev",
        })
        .click();
      await pressFooterSave(p);
      expect((await res).status()).toBe(200);
      expect(await hScroll(p)).toBe(false);
      expect(errors).toEqual([]);
      await p.context().close();
      fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
    }, 60_000);
});

describe("a saved override follows the one save model (issue 2946)", () => {
  it("Save empties the add form; Clear is Not saved, counts, and Save removes it", async () => {
    if (!browser) return;
    fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
    const { p, errors } = await openRotation(1280);
    const writes: string[] = [];
    p.on("request", (r) => {
      if (r.method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/"))
        writes.push(`${r.method()} ${new URL(r.url()).pathname}`);
    });
    const picker = await chooseFor(p, "be-d");
    await picker
      .getByRole("group", { name: "Persona", exact: true })
      .getByRole("button", { name: "be-dev" })
      .click();
    const ov = rot(p, "ov|after_compactions");
    await ov.waitFor();
    await ov.getByRole("textbox", { name: "After compactions" }).fill("5");
    const tag = ov.locator("[data-dn-tag]");
    expect(
      await tag.evaluate((e) => getComputedStyle(e).display === "inline-block"),
    ).toBe(true);
    expect(
      await tag.evaluate((e) => e.getBoundingClientRect().width < 200),
    ).toBe(true);
    await pressFooterSave(p);
    await ov.waitFor({ state: "detached" });
    const status = p.locator("dialog[open] [data-dn-savestatus]");
    const save = p.locator('dialog[open] [data-dn-foot="save"]');
    const list = rot(p, "overrides");
    const clear = list.locator("[data-dn-queue]");
    expect(await clear.count()).toBe(1);
    const before = writes.length;
    await clear.click();
    const entry = list.locator("[data-dn-removing]");
    await entry.waitFor();
    expect(await entry.locator("[data-dn-tag]").count()).toBe(1);
    expect(await entry.getAttribute("data-dn-changed")).not.toBeNull();
    expect(await status.textContent()).toBe(kitT("en", "kit.dn.changeOne"));
    expect(await save.isDisabled()).toBe(false);
    expect(writes.length).toBe(before);
    expect(
      readRotateFile(s!.stateDir).overrides?.persona?.["be-dev"],
    ).toBeDefined();
    await pressFooterSave(p);
    await list.locator("[data-dn-queue]").waitFor({ state: "detached" });
    expect(writes.length).toBeGreaterThan(before);
    expect(
      readRotateFile(s!.stateDir).overrides?.persona?.["be-dev"],
    ).toBeUndefined();
    expect(errors).toEqual([]);
    await p.context().close();
  }, 120_000);

  it("Clear pressed before the save has finished still counts as a change (issue 3151)", async () => {
    if (!browser) return;
    fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
    const { p, errors } = await openRotation(1280);
    const picker = await chooseFor(p, "be-d");
    await picker
      .getByRole("group", { name: "Persona", exact: true })
      .getByRole("button", { name: "be-dev" })
      .click();
    const ov = rot(p, "ov|after_compactions");
    await ov.waitFor();
    await ov.getByRole("textbox", { name: "After compactions" }).fill("5");
    await p.evaluate(() => {
      const seen = new MutationObserver(() => {
        const clear = document.querySelector<HTMLElement>(
          "dialog[open] [data-dn-queue]",
        );
        if (!clear) return;
        seen.disconnect();
        clear.click();
      });
      seen.observe(document.body, { subtree: true, childList: true });
      window.addEventListener(
        "den:setting-saved",
        () => document.body.setAttribute("data-test-saved", ""),
        { once: true },
      );
    });
    await pressFooterSave(p);
    await p.locator("body[data-test-saved]").waitFor();
    expect(
      await rot(p, "overrides").locator("[data-dn-removing]").count(),
    ).toBe(1);
    expect(
      await p.locator("dialog[open] [data-dn-savestatus]").textContent(),
    ).toBe(kitT("en", "kit.dn.changeOne"));
    expect(
      await p.locator('dialog[open] [data-dn-foot="save"]').isDisabled(),
    ).toBe(false);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 120_000);
});

describe("Add override is not a save (issue 2946)", () => {
  it("picking an agent writes nothing; a value is Not saved and counts; Discard drops both", async () => {
    if (!browser) return;
    fs.rmSync(path.join(s!.stateDir, "agent-rotation.json"), { force: true });
    const { p, errors } = await openRotation(1280);
    const writes: string[] = [];
    p.on("request", (r) => {
      if (r.method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/"))
        writes.push(`${r.method()} ${new URL(r.url()).pathname}`);
    });
    const picker = await chooseFor(p, "be-d");
    await picker
      .getByRole("group", { name: "Persona", exact: true })
      .getByRole("button", { name: "be-dev" })
      .click();
    const ov = rot(p, "ov|after_compactions");
    await ov.waitFor();
    const status = p.locator("dialog[open] [data-dn-savestatus]");
    const save = p.locator('dialog[open] [data-dn-foot="save"]');
    expect(writes).toEqual([]);
    expect(await save.isDisabled()).toBe(true);
    expect(await status.textContent()).toBe("");
    await ov.getByRole("textbox", { name: "After compactions" }).fill("5");
    expect(await ov.getAttribute("data-dn-changed")).not.toBeNull();
    expect(await ov.locator("[data-dn-tag]").count()).toBe(1);
    expect(await status.textContent()).toBe(kitT("en", "kit.dn.changeOne"));
    expect(await save.isDisabled()).toBe(false);
    expect(writes).toEqual([]);
    await p.locator('dialog[open] [data-dn-foot="cancel"]').click();
    await p
      .locator('dialog[data-dk-kind="confirm"][open] [data-dk="discard"]')
      .click();
    await p
      .locator("dialog[open][data-dn-footer]")
      .waitFor({ state: "detached" });
    await p.waitForFunction(
      `document.querySelectorAll('[data-entry="${ROT}|ov|after_compactions"]').length === 0`,
    );
    await p.getByRole("link", { name: "Settings", exact: true }).click();
    await settledPane(p);
    await p
      .locator("dialog[open] nav")
      .getByRole("link", { name: "Agents", exact: true })
      .click();
    await settledPane(p);
    await rot(p, "for").waitFor();
    expect(await ov.count()).toBe(0);
    expect(writes).toEqual([]);
    expect(readRotateFile(s!.stateDir)).toEqual({});
    expect(errors).toEqual([]);
    await p.context().close();
  }, 120_000);
});
