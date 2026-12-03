import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SHOTS = process.env.DEN_AGENTS_SHOTS;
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
  s = await startAgentsPageServer({ bins: { codex: "codex-cli 0.50.0" } });
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

async function page(
  url: string,
  width = 1440,
  height = 900,
  signedIn = false,
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height },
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
  p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  if (signedIn) await signInPage(p, s!.stateDir, s!.base, url);
  else await p.goto(url.startsWith("http") ? url : `${s!.base}${url}`);
  return p;
}

const DEN_WIDE = "agents.runtimes";
const NORTH = "workspace.runtimes";
const entry = (p: Page, id: string) =>
  p.locator(`dialog[open] [data-entry="${id}"]`);
const rtRow = (p: Page, list: string, rt: string) => entry(p, `${list}|${rt}`);

async function parts(
  p: Page,
  list: string,
  rt: string,
): Promise<{ name: string; where: string; status: string }> {
  return rtRow(p, list, rt).evaluate((r) => {
    const status = r.querySelector('[role="status"]')!;
    const [name, where] = [...status.parentElement!.children].map((e) =>
      e === status ? "" : (e.textContent ?? "").replace(/\s+/g, " ").trim(),
    );
    return {
      name,
      where,
      status: (status.textContent ?? "").replace(/\s+/g, " ").trim(),
    };
  });
}

async function settingsAt(
  key: string,
  width = 1440,
  project?: string,
): Promise<Page> {
  const p = await page("/", width, 900, true);
  await openSettingRow(p, s!.base, key, { project });
  return p;
}

async function runtimes(p: Page, list: string): Promise<[string, boolean][]> {
  return p
    .locator(`dialog[open] [data-dn-row="action"][data-entry^="${list}|"]`)
    .evaluateAll(
      (rows, prefix) =>
        rows.map((r) => [
          (r as HTMLElement).dataset.entry!.slice(prefix.length),
          (r.querySelector('[role="status"]')?.textContent ?? "")
            .trim()
            .startsWith("✓"),
        ]),
      `${list}|`,
    ) as Promise<[string, boolean][]>;
}

function fake(dir: string, name: string, version: string): string {
  const bin = path.join(s!.tmp, dir, name);
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(
    bin,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi\nexit 1\n`,
    { mode: 0o755 },
  );
  return bin;
}

describe("Settings › Agents › Runtimes (AG-0.5)", () => {
  it("lists each runtime, installed first, with its version, path and source; Set path refuses what isn't it; a workspace's own path is set and cleared", async () => {
    if (skip()) return;
    const p = await settingsAt(DEN_WIDE);
    await rtRow(p, DEN_WIDE, "codex").waitFor({ timeout: 20_000 });
    expect(await runtimes(p, DEN_WIDE)).toEqual([
      ["den-claude", true],
      ["codex", true],
      ["gemini", false],
      ["grok", false],
      ["antigravity", false],
    ]);
    const PATH = `${path.join(s!.tmp, "bin", "codex")} · detected · PATH`;
    expect(await parts(p, DEN_WIDE, "codex")).toEqual({
      name: "Codex CLI",
      where: `OpenAI · Den tools: coming · ${PATH}`,
      status: "✓ 0.50.0",
    });
    const claude = await parts(p, DEN_WIDE, "den-claude");
    expect(claude.name).toBe("Claude Code");
    expect(claude.where).toMatch(/^Anthropic\b/);
    expect(claude.where).not.toContain("Den tools");
    expect((await parts(p, DEN_WIDE, "gemini")).status).toBe("Not installed");
    if (SHOTS)
      await p.screenshot({
        path: path.join(SHOTS, "ag05-settings-runtimes.png"),
        fullPage: true,
      });

    const other = fake("other", "codex", "1.2.3");
    await rtRow(p, DEN_WIDE, "codex")
      .getByRole("button", { name: "Set path…" })
      .click();
    const form = entry(p, `${DEN_WIDE}|codex|path`);
    await form
      .getByRole("textbox", { name: "Path to Codex CLI (every project)" })
      .fill(other);
    await form.getByRole("button", { name: "Save" }).click();
    const refused = form.getByRole("alert");
    await refused.waitFor();
    expect(await refused.textContent()).toMatch(/is not Codex CLI/);
    const userYml = path.join(s!.tmp, "dist", "config", "local", "user.yml");
    const before = fs.existsSync(userYml)
      ? fs.readFileSync(userYml, "utf-8")
      : "";
    expect(before).not.toContain(other);
    await p.context().close();

    const north = fake("north-bin", "codex", "codex-cli 0.52.0");
    const wsYml = () =>
      fs.readFileSync(
        path.join(s!.tmp, "dist", "config", "local", "workspaces.yml"),
        "utf-8",
      );
    const q = await settingsAt(NORTH, 1440, "north");
    const nRow = rtRow(q, NORTH, "codex");
    await nRow.waitFor({ timeout: 20_000 });
    await nRow.getByRole("button", { name: "Set path…" }).click();
    const nForm = entry(q, `${NORTH}|codex|path`);
    await nForm
      .getByRole("textbox", { name: "Path to Codex CLI for north" })
      .fill(north);
    await nForm.getByRole("button", { name: "Save" }).click();
    await nRow.getByRole("button", { name: "Clear" }).waitFor();
    expect(await parts(q, NORTH, "codex")).toEqual({
      name: "Codex CLI",
      where: `OpenAI · Den tools: coming · ${north} · project`,
      status: "✓ 0.52.0",
    });
    expect(wsYml()).toContain(north);
    if (SHOTS)
      await q.screenshot({
        path: path.join(SHOTS, "ag05-settings-workspace-path.png"),
        fullPage: true,
      });
    await q.context().close();

    const all = await settingsAt(DEN_WIDE);
    await rtRow(all, DEN_WIDE, "codex").waitFor({ timeout: 20_000 });
    expect((await parts(all, DEN_WIDE, "codex")).where).toContain(PATH);
    await all.context().close();

    const r = await settingsAt(NORTH, 1440, "north");
    const clear = rtRow(r, NORTH, "codex").getByRole("button", {
      name: "Clear",
    });
    await clear.waitFor({ timeout: 20_000 });
    await clear.click();
    await clear.waitFor({ state: "detached" });
    expect((await parts(r, NORTH, "codex")).where).toContain(PATH);
    expect(wsYml()).not.toContain(north);
    expect(fs.existsSync(s!.ran)).toBe(false);
    await r.context().close();
  }, 120_000);
});

describe("Settings › Agents › Runtimes: no collisions in any language", () => {
  it("the name, its tags and the status never overlap, at 1280 and 390, in en, es and ja", async () => {
    if (skip()) return;
    for (const lang of ["en", "es", "ja"] as const) {
      if (lang !== "en")
        expect(await s!.settings({ language: lang })).toBe(200);
      try {
        for (const width of [1280, 390]) {
          const p = await settingsAt(DEN_WIDE, width);
          await rtRow(p, DEN_WIDE, "grok").waitFor({ timeout: 20_000 });
          const hits = await p
            .locator(
              `dialog[open] [data-dn-row="action"][data-entry^="${DEN_WIDE}|"]`,
            )
            .evaluateAll((rows) => {
              const out: string[] = [];
              const over = (a: DOMRect, b: DOMRect) =>
                a.left < b.right - 0.5 &&
                b.left < a.right - 0.5 &&
                a.top < b.bottom - 0.5 &&
                b.top < a.bottom - 0.5;
              for (const r of rows) {
                const id = (r as HTMLElement).dataset.entry;
                const status = r.querySelector('[role="status"]')!;
                const cell = status.parentElement!;
                const box = cell.getBoundingClientRect();
                const texts = [...cell.children];
                const buttons = [...r.querySelectorAll("button")];
                for (const e of texts) {
                  const b = e.getBoundingClientRect();
                  for (const o of texts)
                    if (o !== e && e.compareDocumentPosition(o) & 4)
                      if (over(b, o.getBoundingClientRect()))
                        out.push(
                          `${id}: ${e.textContent} over ${o.textContent}`,
                        );
                  for (const o of buttons)
                    if (over(b, o.getBoundingClientRect()))
                      out.push(`${id}: ${e.textContent} over ${o.textContent}`);
                  if (b.right > box.right + 0.5)
                    out.push(`${id}: ${e.textContent} past its cell`);
                }
              }
              return out;
            });
          expect([lang, width, hits]).toEqual([lang, width, []]);
          await p.context().close();
        }
      } finally {
        if (lang !== "en") await s!.settings({ language: null });
      }
    }
  }, 150_000);
});

describe("the Start agent dialog (AG-0.5)", () => {
  it.each([
    [1440, 900, 638],
    [375, 812, 343],
  ])(
    "at %ix%i it is the mock's width (%ipx), with the installed runtimes first",
    async (width, height, want) => {
      if (skip()) return;
      const p = await page("/agents?start=1", width, height);
      await p.waitForSelector("#ag-dlg[open]");
      await p.waitForSelector('#ag-runtime option[value="codex"]', {
        state: "attached",
      });
      const box = await p.$eval("#ag-dlg", (e) => {
        const r = e.getBoundingClientRect();
        return { w: r.width, left: r.left, right: r.right };
      });
      expect(Math.round(box.w)).toBe(want);
      expect(box.left).toBeGreaterThanOrEqual(16 - 0.5);
      expect(box.right).toBeLessThanOrEqual(width - 16 + 0.5);
      expect(
        await p.$$eval("#ag-runtime option", (os) =>
          os.map((o) => o.textContent),
        ),
      ).toEqual([
        "Claude Code (persona default)",
        "Claude Code · 9.9.9",
        "Codex CLI · 0.50.0 · Den tools: coming",
        "Gemini CLI — not installed",
        "Grok Build — not installed",
        "Antigravity CLI — not installed",
        "Generic command — the persona has no argv template",
      ]);
      if (SHOTS)
        await p.screenshot({
          path: path.join(SHOTS, `ag05-start-dialog-${width}.png`),
        });
      await p.context().close();
    },
    60_000,
  );

  it("raised no page errors", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
  });
});
