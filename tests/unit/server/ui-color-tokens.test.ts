import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { colourLiterals } from "../helpers/colour-literals.js";
import { browserEntries } from "../helpers/browser-files.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");
const files = browserEntries(PUBLIC)
  .filter((f) => /\.(html|css|js)$/.test(f))
  .sort();

const FN = /\b(?:rgba?|hsla?)\(\s*([^)]*)\)/gi;
const black = (args: string) =>
  /^0[\s,]+0[\s,]+0(?:[\s,/]+[\d.]+%?)?$/.test(args.trim());

function literals(file: string): string[] {
  const text = fs.readFileSync(path.join(PUBLIC, file), "utf-8");
  const out = colourLiterals(text).map((h) => `${file}:${h.line}: ${h.hex}`);
  text.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(FN))
      if (!black(m[1])) out.push(`${file}:${i + 1}: ${m[0]}`);
  });
  return out;
}

describe("UI colors come from theme tokens", () => {
  it("covers the pages, stylesheets and UI scripts", () => {
    for (const f of [
      "index.html",
      "local-dev.html",
      "services.html",
      "logs.html",
      "release.html",
      "environments.html",
      "../../../page-frame/ui/header.js",
      "graph.css",
      "graph.js",
      "../../../page-frame/ui/panel.js",
    ])
      expect(files).toContain(f);
  });

  it.each(files)("%s has no color literal", (f) => {
    expect(literals(f)).toEqual([]);
  });

  it.each(files.filter((f) => f.endsWith(".html")))(
    "%s links /theme.css and sets data-mode before first paint",
    (f) => {
      const html = fs.readFileSync(path.join(PUBLIC, f), "utf-8");
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head).toContain(
        '<link rel="stylesheet" href="/theme.css" id="theme-css" />',
      );
      const script = head.indexOf("dataset.mode");
      expect(script).toBeGreaterThan(-1);
      expect(script).toBeLessThan(head.indexOf("/theme.css"));
    },
  );

  it("never uses accent as a text color (accent-text is for text)", () => {
    const hits = files.flatMap((f) =>
      fs
        .readFileSync(path.join(PUBLIC, f), "utf-8")
        .split("\n")
        .map((l, i) => [l, i + 1] as const)
        .filter(([l]) =>
          /(?<![\w-])color\s*[:=]\s*["']?var\(--accent\)/.test(l),
        )
        .map(([, n]) => `${f}:${n}`),
    );
    expect(hits).toEqual([]);
  });

  it.each(files)("%s draws text only in theme fonts", (f) => {
    expect(fontLiterals(f)).toEqual([]);
  });

  it.each(files)(
    "%s never draws text in a config color (swatch, border, dot only)",
    (f) => {
      expect(configColorText(f)).toEqual([]);
    },
  );
});

const FONT_VAR = /^var\(--(?:sans|mono|display|ja)\)$/;
const FONT_FAMILY = /(?<![\w-])font-family\s*:\s*([^;"'`}]+)/gi;
const FONT_SHORT = /(?<![\w-])font\s*:\s*([^;"'`}]+)/gi;
const FONT_JS = /\.fontFamily\s*=\s*([^;\n]+)/g;

function lines(file: string): [string, number][] {
  return fs
    .readFileSync(path.join(PUBLIC, file), "utf-8")
    .split("\n")
    .map((l, i) => [l, i + 1]);
}

function fontLiterals(file: string): string[] {
  const out: string[] = [];
  for (const [line, n] of lines(file)) {
    for (const m of line.matchAll(FONT_FAMILY)) {
      const v = m[1].trim();
      if (v !== "inherit" && !FONT_VAR.test(v))
        out.push(`${file}:${n}: ${m[0]}`);
    }
    for (const m of line.matchAll(FONT_SHORT)) {
      const v = m[1].trim();
      const family = v.split(/\s+/).pop() ?? "";
      if (v !== "inherit" && !FONT_VAR.test(family))
        out.push(`${file}:${n}: ${m[0]}`);
    }
    for (const m of line.matchAll(FONT_JS)) out.push(`${file}:${n}: ${m[0]}`);
  }
  return out;
}

const CONFIG_COLOR_TEXT = [
  /(?<![\w-])color\s*:\s*var\(--(?:oc|org)\b/gi,
  /(?<![\w-])color\s*:\s*\$\{[^}]*\.color\b/gi,
  /\.style\.color\s*=\s*[^;\n]*\.color\b/g,
  /\.style\.setProperty\(\s*["']color["']\s*,[^)]*\.color\b/g,
];

function configColorText(file: string): string[] {
  const out: string[] = [];
  for (const [line, n] of lines(file))
    for (const re of CONFIG_COLOR_TEXT)
      for (const m of line.matchAll(re)) out.push(`${file}:${n}: ${m[0]}`);
  return out;
}
