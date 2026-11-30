import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/shared/sessions/client.js";
import { sessionPaths } from "../../../src/shared/sessions/paths.js";
import type { ScriptedPty } from "../sessions/helpers/fake-pty.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

let browser: Browser | null = null;
let s: AgentsPageServer;
let sid = "";
let pty: ScriptedPty;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["firefox", "webkit"].includes(process.env.DEN_HELPERS_BROWSER ?? "")
        ? process.env.DEN_HELPERS_BROWSER
        : "chromium"
    ) as "chromium" | "firefox" | "webkit";
    browser = await launchBrowser(pw[engine]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:typist",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  sid = info.ref.id;
  pty = s.made.at(-1)!;
  s.seed({
    id: "typist",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: sid },
    sessionName: "acme-north:typist",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const typed = (from: number) =>
  Buffer.concat(pty.writes.slice(from)).toString("utf8");

async function waitTyped(from: number, want: string, ms = 5000) {
  const t0 = Date.now();
  while (typed(from).length < want.length && Date.now() - t0 < ms)
    await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 300));
  return typed(from);
}

async function open(width: number) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p: Page = await ctx.newPage();
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${s.base}/agents?open=${sid}&layout=tabs`);
  await p.waitForSelector("#agl:not([aria-busy]) .agr", { timeout: 20_000 });
  await p.evaluate(() =>
    (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  const mark = `ready-${Math.random().toString(36).slice(2, 8)}`;
  await p.locator(`.pane[data-id="${sid}"] .xterm`).waitFor();
  await new Promise((r) => setTimeout(r, 300));
  pty.emit(`${mark}$ `);
  await p.waitForFunction(
    (m) =>
      document.querySelector(".pane .xterm-rows")?.textContent?.includes(m),
    mark,
    { timeout: 15_000 },
  );
  await p.focus(`.pane[data-id="${sid}"] textarea.xterm-helper-textarea`);
  return { p, errors };
}

function imeKeys(p: Page, text: string) {
  return p.evaluate(
    ([sel, text]) => {
      const ta = document.querySelector(sel) as HTMLTextAreaElement;
      const key = (type: string, k: string) => {
        const e = new KeyboardEvent(type, {
          key: k,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        Object.defineProperty(e, "keyCode", { get: () => 229 });
        Object.defineProperty(e, "which", { get: () => 229 });
        ta.dispatchEvent(e);
      };
      for (const ch of text) {
        key("keydown", "Process");
        const before = new InputEvent("beforeinput", {
          data: ch,
          inputType: "insertText",
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        if (!ta.dispatchEvent(before)) continue;
        ta.value += ch;
        ta.dispatchEvent(
          new InputEvent("input", {
            data: ch,
            inputType: "insertText",
            bubbles: true,
            composed: true,
          }),
        );
      }
      key("keyup", "Process");
    },
    [`.pane[data-id="${sid}"] textarea.xterm-helper-textarea`, text] as const,
  );
}

function tabHeldIme(p: Page, text: string) {
  return p.evaluate(
    ([sel, text]) => {
      const ta = document.querySelector(sel) as HTMLTextAreaElement;
      const key = (type: string, k: string, code: number, repeat = false) => {
        const e = new KeyboardEvent(type, {
          key: k,
          code: k === "Tab" ? "Tab" : "",
          repeat,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        Object.defineProperty(e, "keyCode", { get: () => code });
        Object.defineProperty(e, "which", { get: () => code });
        ta.dispatchEvent(e);
      };
      let first = true;
      for (const ch of text) {
        key("keydown", "Tab", 9, !first);
        first = false;
        key("keydown", "Process", 229);
        const before = new InputEvent("beforeinput", {
          data: ch,
          inputType: "insertText",
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        if (!ta.dispatchEvent(before)) continue;
        ta.value += ch;
        ta.dispatchEvent(
          new InputEvent("input", {
            data: ch,
            inputType: "insertText",
            bubbles: true,
            composed: true,
          }),
        );
      }
      key("keyup", "Process", 229);
      key("keyup", "Tab", 9);
    },
    [`.pane[data-id="${sid}"] textarea.xterm-helper-textarea`, text] as const,
  );
}

function compose(p: Page, reading: string, out: string) {
  return p.evaluate(
    ([sel, reading, out]) => {
      const ta = document.querySelector(sel) as HTMLTextAreaElement;
      const start = ta.value.length;
      ta.dispatchEvent(
        new CompositionEvent("compositionstart", { data: "", bubbles: true }),
      );
      for (let i = 1; i <= reading.length; i++) {
        const k = new KeyboardEvent("keydown", {
          key: "Process",
          bubbles: true,
          cancelable: true,
          isComposing: true,
        });
        Object.defineProperty(k, "keyCode", { get: () => 229 });
        ta.dispatchEvent(k);
        ta.value = ta.value.slice(0, start) + reading.slice(0, i);
        ta.dispatchEvent(
          new CompositionEvent("compositionupdate", {
            data: reading.slice(0, i),
            bubbles: true,
          }),
        );
      }
      ta.value = ta.value.slice(0, start) + out;
      ta.dispatchEvent(
        new CompositionEvent("compositionend", { data: out, bubbles: true }),
      );
    },
    [
      `.pane[data-id="${sid}"] textarea.xterm-helper-textarea`,
      reading,
      out,
    ] as const,
  );
}

describe.each([1440, 375])("den#165 at %i px", (width) => {
  it("capitals, then IME keys typed fast and held, reach the agent once each, in order", async () => {
    if (!browser) return;
    const { p, errors } = await open(width);
    const from = pty.writes.length;
    await p.keyboard.type("I DID ");
    await waitTyped(from, "I DID ");
    const want = "I DID NOT SAY REMOVE IT! I SAID FIX.";
    await imeKeys(p, want.slice("I DID ".length));
    const got = await waitTyped(from, want);
    expect(JSON.stringify(got)).toBe(JSON.stringify(want));
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("Tab held while typing (the report): each key and each Tab once, in order", async () => {
    if (!browser) return;
    const { p, errors } = await open(width);
    let from = pty.writes.length;
    await p.keyboard.down("Tab");
    for (const ch of "GIVE ME") {
      await p.keyboard.type(ch);
      await p.keyboard.down("Tab");
    }
    await p.keyboard.up("Tab");
    let want = "\tG\tI\tV\tE\t \tM\tE\t";
    let got = await waitTyped(from, want);
    expect(JSON.stringify(got)).toBe(JSON.stringify(want));
    from = pty.writes.length;
    await tabHeldIme(p, "I SAID FIX.");
    want = [..."I SAID FIX."].map((c) => `\t${c}`).join("");
    got = await waitTyped(from, want);
    expect(JSON.stringify(got)).toBe(JSON.stringify(want));
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("a kana composition still goes in once, and IME keys after it too", async () => {
    if (!browser) return;
    const { p, errors } = await open(width);
    const from = pty.writes.length;
    await compose(p, "にほん", "日本");
    const first = await waitTyped(from, "日本");
    expect(JSON.stringify(first)).toBe(JSON.stringify("日本"));
    await imeKeys(p, "OK");
    const got = await waitTyped(from, "日本OK");
    expect(JSON.stringify(got)).toBe(JSON.stringify("日本OK"));
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);
});
