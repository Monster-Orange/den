import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const ROOT = path.join(__dirname, "../../..");
const SRC = path.join(ROOT, "packages/den-ui/src");
const NM = path.join(ROOT, "node_modules");
const ORIGIN = "http://kit.test";
const NONCE = "n0nce";
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
});

const skip = () => !browser;

function importMap(): Record<string, string> {
  const map: Record<string, string> = {};
  const scopes = ["@codemirror", "@lezer", "@marijn"];
  const names = [
    ...scopes.flatMap((s) =>
      fs.readdirSync(path.join(NM, s)).map((n) => `${s}/${n}`),
    ),
    "style-mod",
    "w3c-keyname",
    "crelt",
  ];
  for (const n of names) {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(NM, n, "package.json"), "utf-8"),
    ) as { exports?: unknown; module?: string; main?: string };
    const e = pkg.exports as
      | { ".": { import?: string } | string; import?: string }
      | string
      | undefined;
    const entry =
      (typeof e === "object" && typeof e["."] === "object"
        ? e["."].import
        : typeof e === "object" && typeof e["."] === "string"
          ? e["."]
          : typeof e === "object"
            ? e.import
            : e) ??
      pkg.module ??
      pkg.main!;
    map[n] = `/nm/${n}/${entry.replace(/^\.\//, "")}`;
  }
  return map;
}

const PAGE = (lang: string, style = "") => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap" nonce="${NONCE}">${JSON.stringify({ imports: importMap() })}</script>
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/markdown-editor.css">${style ? `<style nonce="${NONCE}">${style}</style>` : ""}</head>
<body><button id="away">Away</button><div id="host"></div>
<script type="module" src="/page.js" nonce="${NONCE}"></script></body></html>`;

const PAGE_JS = `import * as md from "/markdown-editor.js";
window.seen = { changes: [], submits: 0, escapes: 0, blurs: 0 };
window.mount = (opts) => {
  window.ed = md.mountMarkdownEditor(document.getElementById("host"), {
    value: "",
    onChange: (v) => window.seen.changes.push(v),
    onSubmit: () => { window.seen.submits++; },
    onEscape: () => { window.seen.escapes++; },
    onBlur: () => { window.seen.blurs++; },
    ...opts,
  });
  return true;
};
window.ready = true;`;

interface Opened {
  p: Page;
  release: () => void;
  bad: string[];
}

async function open(
  o: {
    lang?: string;
    hold?: boolean;
    csp?: boolean;
    width?: number;
    style?: string;
  } = {},
): Promise<Opened> {
  const ctx = await browser!.newContext({
    viewport: { width: o.width ?? 1000, height: 700 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  const bad: string[] = [];
  await p.exposeFunction("cspBad", (s: string) => bad.push(s));
  await p.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { cspBad: (s: string) => void }).cspBad(
        `${e.violatedDirective} ${e.blockedURI}`,
      ),
    );
  });
  let release: () => void = () => undefined;
  const held = o.hold
    ? new Promise<void>((r) => {
        release = r;
      })
    : Promise.resolve();
  const headers: Record<string, string> = o.csp
    ? {
        "Content-Security-Policy": `default-src 'self'; script-src 'self' 'nonce-${NONCE}'; style-src 'self' 'nonce-${NONCE}'`,
      }
    : {};
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        headers,
        body: PAGE(o.lang ?? "en", o.style),
      });
    if (u.pathname === "/page.js")
      return r.fulfill({
        contentType: "text/javascript",
        headers,
        body: PAGE_JS,
      });
    if (/^\/[\w-]+\.(js|css)$/.test(u.pathname)) {
      const f = path.join(SRC, u.pathname.slice(1));
      if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: "" });
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        headers,
        body: fs.readFileSync(f, "utf-8"),
      });
    }
    if (u.pathname.startsWith("/nm/")) {
      if (u.pathname.startsWith("/nm/@codemirror/view/")) await held;
      const f = path.join(NM, decodeURIComponent(u.pathname.slice(4)));
      if (!f.startsWith(NM + path.sep) || !fs.existsSync(f))
        return r.fulfill({ status: 404, body: "" });
      return r.fulfill({
        contentType: "text/javascript",
        headers,
        body: fs.readFileSync(f, "utf-8"),
      });
    }
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true);
  return { p, release, bad };
}

const mount = (p: Page, opts: Record<string, unknown> = {}) =>
  p.evaluate(
    (o) => (window as unknown as { mount: (o: unknown) => boolean }).mount(o),
    opts,
  );
const ready = (p: Page) =>
  p.evaluate(
    () => (window as unknown as { ed: { ready: Promise<void> } }).ed.ready,
  );
const value = (p: Page) =>
  p.evaluate(() =>
    (window as unknown as { ed: { getValue(): string } }).ed.getValue(),
  );
const seen = (p: Page) =>
  p.evaluate(
    () =>
      (
        window as unknown as {
          seen: {
            changes: string[];
            submits: number;
            escapes: number;
            blurs: number;
          };
        }
      ).seen,
  );
const content = (p: Page) => p.locator("#host .cm-content");

describe("den-ui Markdown editor in a browser", () => {
  it("typing goes in as Markdown, byte for byte, and the preview is drawn in place", async () => {
    if (skip()) return;
    const { p } = await open();
    await mount(p, { label: "Notes" });
    await ready(p);
    await content(p).click();
    await p.keyboard.type("Hello **world** and `code`");
    const typed = "Hello **world** and `code`";
    expect(await value(p)).toBe(typed);
    expect((await seen(p)).changes.at(-1)).toBe(typed);
    expect(await p.locator("#host .md-marker").allTextContents()).toEqual([
      "**",
      "**",
      "`",
      "`",
    ]);
    await p.locator("#away").click();
    await p.waitForFunction(() => !document.querySelector("#host .md-marker"));
    expect(await content(p).innerText()).toBe("Hello world and code");
    expect(await p.locator("#host .md-strong").innerText()).toBe("world");
    expect(await p.locator("#host .md-code").innerText()).toBe("code");
    expect(await p.locator("#host strong, #host b, #host code").count()).toBe(
      0,
    );
    expect(await p.locator("#host .cm-content").count()).toBe(1);
    expect(await value(p)).toBe(typed);
    expect(await content(p).getAttribute("aria-label")).toBe("Notes");
    expect(await content(p).getAttribute("role")).toBe("textbox");
    expect((await seen(p)).blurs).toBe(1);
    await p.context().close();
  }, 60_000);

  it("Enter continues a list; the toolbar and the shortcut format the selection", async () => {
    if (skip()) return;
    const { p } = await open();
    await mount(p);
    await ready(p);
    await content(p).click();
    await p.keyboard.type("- one");
    await p.keyboard.press("Enter");
    await p.keyboard.type("two");
    expect(await value(p)).toBe("- one\n- two");
    await p.keyboard.press("Enter");
    await p.keyboard.press("Enter");
    expect(await value(p)).toBe("- one\n- two\n");
    await p.keyboard.type("hello world");
    for (let i = 0; i < 5; i++) await p.keyboard.press("Shift+ArrowLeft");
    await p.getByRole("button", { name: /^Bold/ }).click();
    expect(await value(p)).toBe("- one\n- two\nhello **world**");
    await p.keyboard.press("ControlOrMeta+b");
    expect(await value(p)).toBe("- one\n- two\nhello world");
    await p.keyboard.press("ControlOrMeta+Enter");
    expect((await seen(p)).submits).toBe(1);
    await p.keyboard.press("Escape");
    expect((await seen(p)).escapes).toBe(1);
    await p.context().close();
  }, 60_000);

  it("IME: an Enter while composing, or just after it ends, never sends; a later Enter does", async () => {
    if (skip()) return;
    const { p } = await open({ lang: "ja" });
    await mount(p, { mode: "lite", lang: "ja" });
    await ready(p);
    expect(await p.locator("#host [role=toolbar]").count()).toBe(0);
    await content(p).click();
    await p.evaluate(() =>
      window.addEventListener(
        "compositionend",
        () => ((window as unknown as { ended?: number }).ended = Date.now()),
        true,
      ),
    );
    const cdp = await p.context().newCDPSession(p);
    await cdp.send("Input.imeSetComposition", {
      text: "かんじ",
      selectionStart: 3,
      selectionEnd: 3,
    });
    await cdp.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 229,
    });
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 229,
    });
    await cdp.send("Input.insertText", { text: "漢字" });
    await p.keyboard.press("Enter");
    expect((await seen(p)).submits).toBe(0);
    expect(await value(p)).toBe("漢字");
    const grace = (await p.evaluate(
      'import("/markdown-editor.js").then((m) => m.COMPOSITION_GRACE_MS)',
    )) as number;
    await p.waitForFunction(
      (ms) =>
        Date.now() - ((window as unknown as { ended?: number }).ended ?? 0) >
        ms,
      grace,
    );
    await p.keyboard.press("Shift+Enter");
    await p.keyboard.type("x");
    expect(await value(p)).toBe("漢字\nx");
    await p.keyboard.press("Enter");
    expect((await seen(p)).submits).toBe(1);
    expect(await value(p)).toBe("漢字\nx");
    await p.context().close();
  }, 60_000);

  it("words typed before the editor arrives survive the swap, and the caret goes on after them", async () => {
    if (skip()) return;
    const { p, release } = await open({ hold: true });
    await mount(p);
    const standIn = p.locator("#host textarea.md-fallback");
    await standIn.click();
    await p.keyboard.type("Typed before the editor arrived.");
    expect(await standIn.inputValue()).toBe("Typed before the editor arrived.");
    expect((await seen(p)).changes.at(-1)).toBe(
      "Typed before the editor arrived.",
    );
    release();
    await ready(p);
    expect(await standIn.count()).toBe(0);
    await p.keyboard.type(" And after.");
    expect(await value(p)).toBe("Typed before the editor arrived. And after.");
    await p.context().close();
  }, 60_000);

  it("a selection in the stand-in goes over to the editor whole: typing replaces it", async () => {
    if (skip()) return;
    const { p, release } = await open({ hold: true });
    await mount(p, { mode: "lite" });
    const standIn = p.locator("#host textarea.md-fallback");
    await standIn.click();
    await p.keyboard.type("Old words.");
    await standIn.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
    expect((await seen(p)).submits).toBe(0);
    await p.keyboard.press("ControlOrMeta+a");
    release();
    await ready(p);
    await p.keyboard.type("New words.");
    expect(await value(p)).toBe("New words.");
    await p.context().close();
  }, 60_000);

  it("the toolbar works on the stand-in too, before CodeMirror arrives", async () => {
    if (skip()) return;
    const { p, release } = await open({ hold: true });
    await mount(p, { value: "hi there" });
    const standIn = p.locator("#host textarea.md-fallback");
    await standIn.click();
    await p.keyboard.press("ControlOrMeta+a");
    await p.getByRole("button", { name: /^Italic/ }).click();
    expect(await standIn.inputValue()).toBe("*hi there*");
    expect((await seen(p)).changes.at(-1)).toBe("*hi there*");
    release();
    await ready(p);
    expect(await value(p)).toBe("*hi there*");
    await p.context().close();
  }, 60_000);

  it("setValue from outside never calls onChange; destroy takes the editor away", async () => {
    if (skip()) return;
    const { p, release } = await open({ hold: true });
    await mount(p, { value: "a" });
    await p.evaluate(() =>
      (window as unknown as { ed: { setValue(v: string): void } }).ed.setValue(
        "b",
      ),
    );
    expect(await p.locator("#host textarea.md-fallback").inputValue()).toBe(
      "b",
    );
    release();
    await ready(p);
    await p.evaluate(() =>
      (window as unknown as { ed: { setValue(v: string): void } }).ed.setValue(
        "**c**",
      ),
    );
    expect(await value(p)).toBe("**c**");
    expect(await content(p).innerText()).toBe("c");
    expect((await seen(p)).changes).toEqual([]);
    await p.evaluate(() =>
      (window as unknown as { ed: { destroy(): void } }).ed.destroy(),
    );
    expect(await p.locator("#host *").count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("touch sizes: 44px toolbar buttons and 16px text on a narrow screen; desktop keeps 28px and 15px", async () => {
    if (skip()) return;
    const sizes = async (width: number) => {
      const { p, release } = await open({ width, hold: true });
      await mount(p);
      const tool = p
        .locator("#host [role=toolbar]")
        .getByRole("button", { name: /^Bold/ });
      const box = await tool.boundingBox();
      const standIn = await p
        .locator("#host textarea.md-fallback")
        .evaluate((e) => getComputedStyle(e).fontSize);
      release();
      await ready(p);
      const editor = await content(p).evaluate(
        (e) => getComputedStyle(e).fontSize,
      );
      await p.context().close();
      return { w: box!.width, h: box!.height, standIn, editor };
    };
    expect(await sizes(390)).toEqual({
      w: 44,
      h: 44,
      standIn: "16px",
      editor: "16px",
    });
    expect(await sizes(1000)).toEqual({
      w: 28,
      h: 28,
      standIn: "15px",
      editor: "15px",
    });
  }, 60_000);

  it("a host sizes the editor with variables on an ancestor: min and max height, filling its column, font", async () => {
    if (skip()) return;
    const measure = async (style: string) => {
      const { p, release } = await open({ hold: true, style });
      await mount(p, { rows: 3 });
      const box = p.locator("#host [data-markdown-field]");
      const text = box.getByRole("textbox");
      const standIn = await text.evaluate((e) => {
        const c = getComputedStyle(e);
        return {
          h: Math.round(e.getBoundingClientRect().height),
          font: `${c.fontSize} ${c.lineHeight}`,
        };
      });
      release();
      await ready(p);
      const fieldH = await box.evaluate((f) =>
        Math.round(f.getBoundingClientRect().height),
      );
      const after = await text.evaluate((content) => {
        const scroller = content.parentElement!;
        const editor = scroller.parentElement!;
        const field = editor.closest("[data-markdown-field]")!;
        const c = getComputedStyle(content);
        return {
          editorToBottom: Math.round(
            field.getBoundingClientRect().bottom -
              editor.getBoundingClientRect().bottom,
          ),
          scrollerMax: getComputedStyle(scroller).maxHeight,
          font: `${c.fontSize} ${c.lineHeight}`,
        };
      });
      await p.context().close();
      return { standIn, field: fieldH, ...after };
    };
    const tall = await measure(
      "#host { --md-editor-min-height: 420px; --md-editor-max-height: none; }",
    );
    expect(tall.standIn.h).toBe(420);
    expect(tall.field).toBeGreaterThanOrEqual(420);
    expect(tall.scrollerMax).toBe("none");
    const fill = await measure(
      "#host { display: flex; flex-direction: column; height: 600px; --md-editor-grow: 1; }",
    );
    expect(fill.field).toBe(600);
    expect(fill.editorToBottom).toBeLessThanOrEqual(1);
    const font = await measure(
      "#host { --md-font-size: 14px; --md-line-height: 1.6; }",
    );
    expect(font.standIn.font).toBe("14px 22.4px");
    expect(font.font).toBe("14px 22.4px");
  }, 60_000);

  it("speaks the page's language, and runs under a strict CSP with a nonce", async () => {
    if (skip()) return;
    const { p, bad } = await open({ lang: "ja", csp: true });
    await mount(p, { nonce: NONCE, placeholder: "ここに書く" });
    await ready(p);
    expect(
      await p.locator("#host [role=toolbar]").getAttribute("aria-label"),
    ).toBe("書式");
    expect(
      await p
        .locator("#host [role=toolbar]")
        .getByRole("button", { name: /^太字/ })
        .getAttribute("aria-label"),
    ).toMatch(/^太字（(⌘|Ctrl\+)B）$/);
    expect(
      await p
        .locator("#host .cm-editor")
        .evaluate((e) => getComputedStyle(e).display),
    ).toBe("flex");
    expect(await p.locator("#host .cm-placeholder").innerText()).toBe(
      "ここに書く",
    );
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);
});

const TOGGLE = "#host [data-md-full-toggle]";
const box = (p: Page) => p.locator("#host [data-markdown-field]");
const focused = (p: Page, sel: string) =>
  p.evaluate((s) => document.activeElement === document.querySelector(s), sel);
const shape = (p: Page) =>
  p.evaluate(() => {
    const f = document.querySelector("#host [data-markdown-field]")!;
    const attrs = (e: Element) =>
      [...e.attributes].map((a) => `${a.name}=${a.value}`).sort();
    return {
      box: attrs(f),
      children: [...f.children].map((c) => c.className),
      tools: [...f.querySelectorAll("[role=toolbar] > *")].map(
        (c) => c.className,
      ),
      inert: document.querySelectorAll("[inert]").length,
    };
  });
const fills = async (p: Page) => {
  const r = (await box(p).boundingBox())!;
  const v = p.viewportSize()!;
  expect([r.x, r.y, r.width, r.height].map(Math.round)).toEqual([
    0,
    0,
    v.width,
    v.height,
  ]);
};

describe("den-ui Markdown editor full screen (#2509)", () => {
  it.each([390, 1280])(
    "fills a %ipx viewport; Escape and the toggle go back with focus, text and caret kept",
    async (width) => {
      if (skip()) return;
      const { p, bad } = await open({ width, csp: true });
      await mount(p, { fullScreen: true, label: "Notes", nonce: NONCE });
      await ready(p);
      await content(p).click();
      await p.keyboard.type("abcd");
      await p.keyboard.press("ArrowLeft");
      await p.keyboard.press("ArrowLeft");
      const before = await shape(p);
      const position = () =>
        box(p).evaluate((e) => getComputedStyle(e).position);
      expect(await position()).not.toBe("fixed");
      for (const leave of ["Escape", "toggle"]) {
        await p.locator(TOGGLE).click();
        await fills(p);
        expect(await box(p).getAttribute("data-md-full")).toBe("true");
        expect(await box(p).getAttribute("role")).toBe("dialog");
        expect(await box(p).getAttribute("aria-modal")).toBe("true");
        expect(await p.locator("#away").getAttribute("inert")).toBe("");
        expect(
          await p.evaluate(
            () => getComputedStyle(document.documentElement).overflow,
          ),
        ).toBe("hidden");
        expect(await focused(p, "#host [data-md-editor]")).toBe(true);
        await box(p).evaluate((e) => {
          const foot = document.createElement("div");
          foot.className = "den-rb-foot";
          e.append(foot);
        });
        if (leave === "Escape") await p.keyboard.press("Escape");
        else await p.locator(TOGGLE).click();
        expect(await box(p).getAttribute("data-md-full")).toBe(null);
        expect(await focused(p, TOGGLE)).toBe(true);
        expect(await shape(p)).toEqual(before);
        expect((await box(p).boundingBox())!.height).toBeLessThan(400);
        await content(p).focus();
      }
      await p.keyboard.type("X");
      expect(await value(p)).toBe("abXcd");
      expect((await seen(p)).escapes).toBe(0);
      expect(bad).toEqual([]);
      await p.context().close();
    },
    60_000,
  );

  it("inside a modal dialog Escape leaves full screen first, and the dialog stays open", async () => {
    if (skip()) return;
    const { p } = await open({
      width: 1280,
      style:
        "dialog{width:500px;height:300px;overflow:auto;transform:translateX(5px)}",
    });
    await p.evaluate(() => {
      const d = document.createElement("dialog");
      d.id = "dlg";
      document.body.append(d);
      d.append(document.getElementById("host")!);
      d.showModal();
    });
    await mount(p, { fullScreen: true, onEscape: null });
    await ready(p);
    await p.locator(TOGGLE).click();
    await fills(p);
    await p.keyboard.type("kept");
    await p.evaluate(() => {
      const w = window as unknown as { heard: number };
      w.heard = 0;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") w.heard++;
      });
    });
    const heard = () =>
      p.evaluate(() => (window as unknown as { heard: number }).heard);
    await p.keyboard.press("Escape");
    expect(await heard()).toBe(0);
    expect(await box(p).getAttribute("data-md-full")).toBe(null);
    expect(
      await p.evaluate(
        () => (document.getElementById("dlg") as HTMLDialogElement).open,
      ),
    ).toBe(true);
    expect(await value(p)).toBe("kept");
    await content(p).focus();
    await p.keyboard.press("Escape");
    expect(await heard()).toBe(1);
    await p.context().close();
  }, 60_000);

  it("works on the stand-in, and destroy or readOnly while full screen frees the page", async () => {
    if (skip()) return;
    const { p, release } = await open({ hold: true });
    await mount(p, { fullScreen: true });
    await p.locator(TOGGLE).click();
    await fills(p);
    expect(await focused(p, "#host [data-md-editor]")).toBe(true);
    release();
    await ready(p);
    await fills(p);
    const inert = () => p.locator("[inert]").count();
    await p.evaluate(() =>
      (window as unknown as { ed: { update(o: object): void } }).ed.update({
        readOnly: true,
      }),
    );
    expect(await inert()).toBe(0);
    expect(await box(p).getAttribute("data-md-full")).toBe(null);
    await p.evaluate(() =>
      (window as unknown as { ed: { update(o: object): void } }).ed.update({
        readOnly: false,
      }),
    );
    await p.locator(TOGGLE).click();
    await p.evaluate(() =>
      (window as unknown as { ed: { destroy(): void } }).ed.destroy(),
    );
    expect(await inert()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("without the option there is no toggle; rows sets the starting height; reduced motion has no animation", async () => {
    if (skip()) return;
    const { p } = await open();
    await mount(p, { rows: 12 });
    await ready(p);
    expect(await p.locator(TOGGLE).count()).toBe(0);
    expect((await content(p).boundingBox())!.height).toBeGreaterThanOrEqual(
      12 * 1.5 * 15,
    );
    await p.evaluate(() =>
      (window as unknown as { ed: { update(o: object): void } }).ed.update({
        fullScreen: true,
      }),
    );
    await p.locator(TOGGLE).click();
    expect(
      await box(p).evaluate((e) => getComputedStyle(e).animationName),
    ).toBe("none");
    await p.context().close();
  }, 60_000);

  it.each(["light", "dark"] as const)(
    "the toggle meets AA contrast in the %s theme",
    async (colorScheme) => {
      if (skip()) return;
      const { p } = await open();
      await p.emulateMedia({ colorScheme });
      await p.evaluate(
        (t) => document.documentElement.setAttribute("data-theme", t),
        colorScheme,
      );
      await mount(p, { fullScreen: true });
      await ready(p);
      await p.locator(TOGGLE).click();
      const ratio = await p.locator(TOGGLE).evaluate((b) => {
        const lum = (css: string) => {
          const c = document.createElement("canvas").getContext("2d")!;
          c.fillStyle = css;
          c.fillRect(0, 0, 1, 1);
          const [r, g, bl] = [...c.getImageData(0, 0, 1, 1).data].map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
        };
        const [hi, lo] = [
          lum(getComputedStyle(b).color),
          lum(
            getComputedStyle(b.closest("[data-markdown-field]")!)
              .backgroundColor,
          ),
        ].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      });
      expect(ratio).toBeGreaterThanOrEqual(4.5);
      await p.context().close();
    },
    60_000,
  );
});

const HEAD = "#host [data-md-full-head]";
const TITLE = "#host [data-md-full-title]";
const SUMMARY = "#host [data-md-full-summary]";
const COUNT = "#host [data-md-full-count]";
const ACTIONS = "#host [data-md-full-actions]";

const hostForm = (p: Page) =>
  p.evaluate(() => {
    const host = document.getElementById("host")!;
    const form = document.createElement("form");
    form.id = "frm";
    host.before(form);
    form.append(host);
    const row = document.createElement("div");
    row.id = "row";
    row.innerHTML =
      '<button type="button" id="cancel">c</button><button id="save">s</button>';
    const after = document.createElement("span");
    after.id = "after";
    form.append(row, after);
    const w = window as unknown as { sent: number; cancels: number };
    w.sent = 0;
    w.cancels = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      w.sent++;
    });
    row.querySelector("#cancel")!.addEventListener("click", () => w.cancels++);
  });
const mountSlots = (p: Page, more: Record<string, unknown> = {}) =>
  p.evaluate((extra) => {
    const w = window as unknown as { mount: (o: object) => void };
    w.mount({
      label: "Notes",
      maxLength: 20000,
      fullScreen: {
        title: "Edit <b>one</b>",
        summary: "A · B",
        actions: document.getElementById("row"),
      },
      ...extra,
    });
  }, more);
const counted = (p: Page, lang: string, n: number) =>
  p.evaluate(
    ([l, v]) => {
      const f = new Intl.NumberFormat(l as string);
      return `${f.format(v as number)} / ${f.format(20000)}`;
    },
    [lang, n] as const,
  );
const rowHome = (p: Page) =>
  p.evaluate(() => {
    const row = document.getElementById("row")!;
    return [row.parentElement!.id, row.nextElementSibling?.id, row.inert];
  });

describe("den-ui Markdown editor full screen title, count and actions (#2586)", () => {
  it("shows them only in full screen; the title names the dialog; the count follows the text", async () => {
    if (skip()) return;
    const { p, bad } = await open({ csp: true });
    await hostForm(p);
    await mountSlots(p, { nonce: NONCE, value: "abc" });
    await ready(p);
    expect(await p.locator(`${HEAD}, ${COUNT}, ${ACTIONS}`).count()).toBe(0);
    await p.locator(TOGGLE).click();
    expect(await p.locator(TITLE).textContent()).toBe("Edit <b>one</b>");
    expect(await p.locator(SUMMARY).textContent()).toBe("A · B");
    const titleId = await p.locator(TITLE).getAttribute("id");
    expect(await box(p).getAttribute("aria-labelledby")).toBe(titleId);
    expect(await box(p).getAttribute("aria-label")).toBe(null);
    expect(await box(p).getAttribute("aria-describedby")).toBe(
      await p.locator(SUMMARY).getAttribute("id"),
    );
    expect(await p.locator(COUNT).textContent()).toBe(
      await counted(p, "en", 3),
    );
    await p.keyboard.press("End");
    await p.keyboard.type("d");
    expect(await p.locator(COUNT).textContent()).toBe(
      await counted(p, "en", 4),
    );
    await p.evaluate(() =>
      (window as unknown as { ed: { setValue(v: string): void } }).ed.setValue(
        "x".repeat(1234),
      ),
    );
    expect(await p.locator(COUNT).textContent()).toBe(
      await counted(p, "en", 1234),
    );
    await p.keyboard.press("Escape");
    expect(await p.locator(`${HEAD}, ${COUNT}, ${ACTIONS}`).count()).toBe(0);
    expect(await focused(p, TOGGLE)).toBe(true);
    expect(await box(p).getAttribute("aria-describedby")).toBe(null);
    expect(bad).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("the host's buttons come along: usable in full screen, submit the form, and go back where they were", async () => {
    if (skip()) return;
    const { p } = await open();
    await hostForm(p);
    await mountSlots(p);
    await ready(p);
    const home = await rowHome(p);
    expect(home).toEqual(["frm", "after", false]);
    await p.locator(TOGGLE).click();
    expect(await p.locator(`${ACTIONS} > #row`).count()).toBe(1);
    await content(p).press("Tab");
    expect(await focused(p, "#cancel")).toBe(true);
    await p.keyboard.press("Tab");
    expect(await focused(p, "#save")).toBe(true);
    await p.locator("#cancel").click();
    await p.locator("#save").click();
    await content(p).press("ControlOrMeta+Enter");
    expect(
      await p.evaluate(() => {
        const w = window as unknown as { sent: number; cancels: number };
        return [w.sent, w.cancels];
      }),
    ).toEqual([1, 1]);
    expect((await seen(p)).submits).toBe(1);
    await p.locator(TOGGLE).click();
    expect(await rowHome(p)).toEqual(home);
    for (const end of ["readOnly", "destroy"]) {
      if (end === "destroy")
        await p.evaluate(() =>
          (window as unknown as { ed: { update(o: object): void } }).ed.update({
            readOnly: false,
          }),
        );
      await p.locator(TOGGLE).click();
      await p.evaluate((how) => {
        const { ed } = window as unknown as {
          ed: { update(o: object): void; destroy(): void };
        };
        if (how === "destroy") ed.destroy();
        else ed.update({ readOnly: true });
      }, end);
      expect(await rowHome(p)).toEqual(home);
    }
    await p.context().close();
  }, 60_000);

  it("update while full screen redraws the title and keeps the buttons working", async () => {
    if (skip()) return;
    const { p } = await open();
    await hostForm(p);
    await mountSlots(p);
    await ready(p);
    await p.locator(TOGGLE).click();
    await p.evaluate(() => {
      const { ed } = window as unknown as { ed: { update(o: object): void } };
      ed.update({
        fullScreen: {
          title: "two",
          actions: document.getElementById("row"),
        },
      });
    });
    expect(await p.locator(TITLE).textContent()).toBe("two");
    expect(await p.locator(SUMMARY).count()).toBe(0);
    expect(await p.locator(HEAD).count()).toBe(1);
    expect(
      await p.evaluate(
        () =>
          document.querySelector("[data-markdown-field]")!.firstElementChild!
            .className,
      ),
    ).toBe("md-full-head");
    await p.locator("#cancel").click();
    await p.locator(TOGGLE).click();
    expect(await rowHome(p)).toEqual(["frm", "after", false]);
    await p.context().close();
  }, 60_000);

  it("fullScreen: true draws none of them", async () => {
    if (skip()) return;
    const { p } = await open();
    await mount(p, { fullScreen: true, maxLength: 20000 });
    await ready(p);
    await p.locator(TOGGLE).click();
    expect(await p.locator(`${HEAD}, ${COUNT}, ${ACTIONS}`).count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it.each([
    [390, "light"],
    [390, "dark"],
    [1280, "light"],
    [1280, "dark"],
  ] as Array<[number, "light" | "dark"]>)(
    "at %ipx in %s only the text scrolls, and the added text meets AA",
    async (width, theme) => {
      if (skip()) return;
      const { p } = await open({ width, lang: "ja" });
      await p.emulateMedia({ colorScheme: theme });
      await p.evaluate(
        (t) => document.documentElement.setAttribute("data-theme", t),
        theme,
      );
      await hostForm(p);
      await mountSlots(p, { value: "line\n".repeat(200) });
      await ready(p);
      await p.locator(TOGGLE).click();
      await fills(p);
      expect(await p.locator(COUNT).textContent()).toBe(
        await counted(p, "ja", 1000),
      );
      for (const part of [TITLE, SUMMARY, COUNT, "#save", TOGGLE]) {
        const r = (await p.locator(part).boundingBox())!;
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.height).toBeLessThanOrEqual(700);
        expect(r.x + r.width).toBeLessThanOrEqual(width);
      }
      expect(
        await p
          .locator("#host [data-md-editor]")
          .evaluate(
            (e) =>
              e.parentElement!.scrollHeight > e.parentElement!.clientHeight,
          ),
      ).toBe(true);
      for (const part of [TITLE, SUMMARY, COUNT]) {
        const ratio = await p.locator(part).evaluate((e) => {
          const lum = (css: string) => {
            const c = document.createElement("canvas").getContext("2d")!;
            c.fillStyle = css;
            c.fillRect(0, 0, 1, 1);
            const [r, g, bl] = [...c.getImageData(0, 0, 1, 1).data].map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
          };
          const [hi, lo] = [
            lum(getComputedStyle(e).color),
            lum(
              getComputedStyle(e.closest("[data-markdown-field]")!)
                .backgroundColor,
            ),
          ].sort((x, y) => y - x);
          return (hi! + 0.05) / (lo! + 0.05);
        });
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      }
      await p.context().close();
    },
    60_000,
  );
});

describe("den-ui Markdown editor full screen inside a kit dialog (#2586)", () => {
  it("Tab goes round the full screen's own controls, never stuck on the last button", async () => {
    if (skip()) return;
    const { p } = await open({ width: 1280 });
    await p.evaluate(() => {
      const d = document.createElement("dialog");
      d.id = "dlg";
      d.innerHTML =
        '<form method="dialog"><input id="name"><div id="slot"></div><div id="row"><button type="button" id="save">s</button></div></form>';
      document.body.append(d);
      d.querySelector("#slot")!.append(document.getElementById("host")!);
    });
    await p.evaluate(
      'import("/dialog.js").then((k) => k.mountDialog(document.getElementById("dlg")).show())',
    );
    await mount(p, {
      fullScreen: { title: "t", actions: null },
    });
    await ready(p);
    await p.evaluate(() =>
      (window as unknown as { ed: { update(o: object): void } }).ed.update({
        fullScreen: { actions: document.getElementById("row") },
      }),
    );
    await p.locator(TOGGLE).click();
    await p.locator("#save").focus();
    await p.keyboard.press("Tab");
    const inBox = () =>
      p.evaluate(() => {
        const a = document.activeElement!;
        return [!!a.closest("[data-md-full]"), a.id === "save"];
      });
    expect(await inBox()).toEqual([true, false]);
    await p.keyboard.press("Shift+Tab");
    expect(await focused(p, "#save")).toBe(true);
    await p.context().close();
  }, 60_000);
});
