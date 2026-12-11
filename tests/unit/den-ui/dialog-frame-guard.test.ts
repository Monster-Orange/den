import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
const ROOT = path.join(__dirname, "../../..");
const PUBLIC = path.join(ROOT, "src/ui/server/public");

const FRAME = [
  "packages/den-ui/src/dialog.js",
  "packages/den-ui/src/dialog.css",
];

type Known = Record<string, { n: number; why: string }>;

const NOT_MOVED: Known = {
  "packages/den-ui/src/dialog-nav.css": {
    n: 1,
    why: "the Settings and Account pop-up fills the phone screen with square corners",
  },
  "packages/den-ui/src/report.css": {
    n: 3,
    why: "the kit's Report pop-up, not yet on the frame",
  },
  "packages/den-ui/src/report.js": {
    n: 1,
    why: "the kit's Report pop-up, not yet on the frame",
  },
  "src/page-frame/ui/shell.js": {
    n: 1,
    why: "the menus' see-through backdrop (.den-pop), not a dialog frame",
  },
  "src/ui/server/public/agents.html": {
    n: 7,
    why: "the Agents page's own pop-ups, not yet on the frame",
  },
  "src/ui/server/public/persona-ui.css": {
    n: 4,
    why: "the persona form's pop-up, not yet on the frame",
  },
};

const LAYERS: Known = {
  "packages/den-ui/src/markdown-editor.css": {
    n: 1,
    why: "the Markdown editor's full screen: the field itself fills the window as a popover, with no dialog footer (issue 2509)",
  },
  "packages/den-ui/src/popups.html": {
    n: 1,
    why: "the pop-up gallery's phone preview, a design page only",
  },
  "packages/den-ui/src/shell.css": {
    n: 2,
    why: "the kit shell's scrim (.den-scrim) behind the side rail when it opens over the page",
  },
  "src/page-frame/ui/shell.js": {
    n: 1,
    why: "the command palette (.den-pal-wrap): a search field and its list over the page, not a dialog with a footer (issue 806)",
  },
};

const above = (found: Record<string, number>, known: Known) =>
  Object.entries(found)
    .filter(([f, n]) => n > (known[f]?.n ?? 0))
    .map(([f, n]) => `${f}: ${n} (allowed ${known[f]?.n ?? 0})`);

const CREATE = /<dialog\b|createElement\(\s*["']dialog["']\s*\)/g;
const BACKDROP = /::backdrop\s*\{[^}]*\bbackground/g;
const RADIUS = /(?:\bdialog\b|-dlg\b)[^{}]*\{[^}]*\bborder-radius\s*:/g;

const uncomment = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "");

export function offences(src: string): number {
  const code = uncomment(src);
  return (
    (code.match(CREATE) ?? []).length +
    (code.match(BACKDROP) ?? []).length +
    (code.match(RADIUS) ?? []).length
  );
}

const FIXED = /position\s*:\s*fixed\b/g;
const ZERO = String.raw`0(?:px)?\s*(?:!important\s*)?(?:[;"'\x60}\n]|$)`;
const AT = String.raw`(?:^|[\s;{"'\x60])`;
const INSET0 = new RegExp(AT + String.raw`inset\s*:\s*` + ZERO);
const EDGE0 = (side: string) =>
  new RegExp(AT + side + String.raw`\s*:\s*` + ZERO);
const FULL_W = /\bwidth\s*:\s*100(?:vw|dvw|%)/;
const FULL_H = /\bheight\s*:\s*100(?:vh|dvh|%)/;

export function overlays(src: string): number {
  const code = uncomment(src);
  let n = 0;
  for (const m of code.matchAll(FIXED)) {
    const at = m.index ?? 0;
    const from = Math.max(
      0,
      code.lastIndexOf("{", at),
      code.lastIndexOf("}", at),
      at - 400,
    );
    let to = code.indexOf("}", at);
    if (to < 0 || to > at + 400) to = at + 400;
    const rule = code.slice(from, to + 1);
    const pinned = ["top", "right", "bottom", "left"].every((s) =>
      EDGE0(s).test(rule),
    );
    if (INSET0.test(rule) || pinned || (FULL_W.test(rule) && FULL_H.test(rule)))
      n++;
  }
  return n;
}

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (
      /\.(js|mjs|ts|html|css)$/.test(e.name) &&
      !e.name.endsWith(".d.ts")
    )
      out.push(path.relative(ROOT, p));
  }
  return out;
}

function scan(count = offences): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of ["src", "packages"].flatMap((d) => files(path.join(ROOT, d))))
    if (!FRAME.includes(f)) {
      const n = count(fs.readFileSync(path.join(ROOT, f), "utf-8"));
      if (n) out[f] = n;
    }
  return out;
}

describe("issues 669, 670: Den's pages draw no dialog of their own", () => {
  it("the check can fail", () => {
    expect(offences('const d = document.createElement("dialog");')).toBe(1);
    expect(offences("<dialog id=x></dialog>")).toBe(1);
    expect(
      offences(
        ".x-dlg{border-radius:10px}.x-dlg::backdrop{background:rgba(0,0,0,.25)}",
      ),
    ).toBe(2);
    expect(offences("dialog.y {\n  border-radius: 12px;\n}")).toBe(1);
    expect(
      offences("/* a <dialog> in a comment */ .row{border-radius:4px}"),
    ).toBe(0);
  });

  it("each file not moved yet has its reason", () => {
    for (const [f, k] of [
      ...Object.entries(NOT_MOVED),
      ...Object.entries(LAYERS),
    ])
      expect([f, k.why.length > 20, fs.existsSync(path.join(ROOT, f))]).toEqual(
        [f, true, true],
      );
  });

  it("each file not moved yet still has exactly its count, so a removed one leaves no allowance behind", () => {
    const dialogs = scan();
    const layers = scan(overlays);
    for (const [f, k] of Object.entries(NOT_MOVED)) expect([f, dialogs[f] ?? 0]).toEqual([f, k.n]);
    for (const [f, k] of Object.entries(LAYERS)) expect([f, layers[f] ?? 0]).toEqual([f, k.n]);
  });

  it("the frame is the kit's dialog, and it is there", () => {
    for (const f of FRAME)
      expect([f, fs.existsSync(path.join(ROOT, f))]).toEqual([f, true]);
  });

  it("no file in src/ or packages/ but the frame starts to; the ones not moved yet only go down", () => {
    expect(above(scan(), NOT_MOVED)).toEqual([]);
  });
});

describe("issue 793: no page draws a full-window pop-up of its own", () => {
  it("the check can fail", () => {
    expect(
      overlays(
        'el.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.5);";',
      ),
    ).toBe(1);
    expect(overlays(".veil {\n  position: fixed;\n  inset: 0;\n}")).toBe(1);
    expect(
      overlays(
        ".veil { position: fixed; top: 0; right: 0; bottom: 0; left: 0 }",
      ),
    ).toBe(1);
    expect(
      overlays(".veil { position: fixed; width: 100vw; height: 100vh; }"),
    ).toBe(1);
    expect(
      overlays(
        ".toast { position: fixed; bottom: 70px; left: 50%; }" +
          ".menu { position: fixed; inset: auto; }" +
          ".drawer { position: fixed; top: 0; right: 0; bottom: 0; width: 420px; }",
      ),
    ).toBe(0);
    expect(overlays("/* position: fixed; inset: 0 */ .x { color: red }")).toBe(
      0,
    );
  });

  it("issue 806: Add Service is the kit's dialog, never a layer of its own", () => {
    expect(
      overlays(fs.readFileSync(path.join(PUBLIC, "local-dev.html"), "utf-8")),
    ).toBe(0);
    const mod = fs.readFileSync(path.join(PUBLIC, "add-service.js"), "utf-8");
    expect(overlays(mod) + offences(mod)).toBe(0);
    expect(mod).toMatch(/\bdialogHtml\(/);
    expect(mod).toMatch(/\bmountDialog\(/);
  });

  it("issue 2509: the editor's only full-window layer is its full-screen state", () => {
    const css = fs
      .readFileSync(
        path.join(ROOT, "packages/den-ui/src/markdown-editor.css"),
        "utf-8",
      )
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const layers = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
      .filter(([rule]) => overlays(rule) > 0)
      .map(([, selector]) => selector!.trim());
    expect(layers).toEqual([".md-field[data-md-full]"]);
  });

  it("no file in src/ or packages/ but the frame starts to draw one; the ones left only go down", () => {
    expect(above(scan(overlays), LAYERS)).toEqual([]);
  });
});
