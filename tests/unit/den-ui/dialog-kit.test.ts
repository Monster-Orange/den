import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  DIALOG_WORDS,
  failedLine,
  answerOf,
  askSpec,
  configureDialog,
  dialogHtml,
  dialogWord,
  firstFocus,
} from "../../../packages/den-ui/src/dialog.js";
import { domainUiFile, kitAssetFile } from "../../../src/page-kit/ui-assets.js";

const ROOT = path.join(__dirname, "../../..");
const SRC = fs.readFileSync(
  path.join(ROOT, "packages/den-ui/src/dialog.js"),
  "utf-8",
);
const PUBLIC = path.join(ROOT, "src/ui/server/public");

const productNames = (src: string): string[] =>
  [
    ...src.replace(/den-btn/g, "").matchAll(/\b[dD]en(?:[A-Z_$][\w$]*)?\b/g),
  ].map((m) => m[0]);

export function nativeCalls(src: string): string[] {
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  return [
    ...code.matchAll(/(?<![\w.$])(?:window\.)?(confirm|prompt|alert)\s*\(/g),
  ].map((m) => m[1]!);
}

const ids = { h: "h1", m: "m1" };

describe("den#133 kit: dialog.js stands alone", () => {
  it("finds a product name when one is there (the check can fail)", () => {
    expect(productNames("window.denShell.t")).toEqual(["denShell"]);
    expect(productNames('h["X-Den-Id"]; c = "den-btn dk-btn"')).toEqual([
      "Den",
    ]);
  });
  it("names no product", () => {
    expect(productNames(SRC)).toEqual([]);
  });
  it("has no colour of its own (tokens only)", () => {
    expect(SRC.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    expect(SRC.match(/\brgba?\(|\bhsla?\(/g) ?? []).toEqual([]);
  });
  it("en, es and ja have the same words", () => {
    const en = Object.keys(DIALOG_WORDS.en).sort();
    expect(Object.keys(DIALOG_WORDS).sort()).toEqual(["en", "es", "ja"]);
    expect(Object.keys(DIALOG_WORDS.es).sort()).toEqual(en);
    expect(Object.keys(DIALOG_WORDS.ja).sort()).toEqual(en);
  });
});

describe("den#133 kit: the words and the markup", () => {
  it("a product's words win; the kit's are the fallback", () => {
    configureDialog({ lang: () => "es", words: {}, report: null });
    expect(dialogWord("cancel")).toBe("Cancelar");
    configureDialog({ words: { es: { cancel: "Mejor no" } } });
    expect(dialogWord("cancel")).toBe("Mejor no");
    configureDialog({ lang: () => "xx", words: {} });
    expect(dialogWord("ok")).toBe("OK");
  });

  it("confirm: a danger OK, Cancel before it, the Report first, escaped", () => {
    configureDialog({
      lang: () => "en",
      words: {},
      report: () => '<button data-report="x">Report</button>',
    });
    const html = dialogHtml(
      "confirm",
      { title: "Gone <b>?", message: 'a "b"\nc', danger: true, okLabel: "Go" },
      ids,
    );
    expect(html).toContain('<h2 id="h1" tabindex="-1">Gone &lt;b&gt;?</h2>');
    expect(html).toContain(
      '<div class="dk-msg" id="m1"><p class="dk-text">a &quot;b&quot;\nc</p></div>',
    );
    expect(html).toMatch(
      /class="dk-ft"><button data-report="x">Report<\/button><button type="submit" class="den-btn dk-btn" value="cancel" data-dk="cancel" formnovalidate>Cancel<\/button><button type="submit" class="den-btn dk-btn danger dk-danger" value="ok" data-dk="ok">Go<\/button>/,
    );
    expect(html).not.toContain("dk-primary");
  });

  it("text: a field with its first value; tell: no Cancel; the kit's own Report when the product passes none", () => {
    configureDialog({ report: () => "" });
    const text = dialogHtml("text", { title: "Rename", value: 'x"y' }, ids);
    expect(text).toContain('data-dk="field"');
    expect(text).toContain('value="x&quot;y"');
    expect(text).toContain('aria-label="Rename"');
    expect(text).toContain("dk-primary");
    const tellHtml = dialogHtml("tell", { message: "Done" }, ids);
    expect(tellHtml).not.toContain('data-dk="cancel"');
    expect(tellHtml).toContain("data-dk-report-open");
  });

  it("focus starts on the safe answer for danger, the field for text, else OK", () => {
    expect(firstFocus("confirm", { danger: true })).toBe("cancel");
    expect(firstFocus("confirm", {})).toBe("ok");
    expect(firstFocus("text", { danger: true })).toBe("field");
    expect(firstFocus("tell", {})).toBe("ok");
  });

  it("answers: confirm true/false, text the text or null, tell nothing", () => {
    expect(answerOf("confirm", true)).toBe(true);
    expect(answerOf("confirm", false)).toBe(false);
    expect(answerOf("text", true, "north")).toBe("north");
    expect(answerOf("text", true, "")).toBe("");
    expect(answerOf("text", false, "north")).toBeNull();
    expect(answerOf("tell", true)).toBeUndefined();
  });

  it("confirm and tell are alertdialogs, text a dialog; each named and described", () => {
    expect(SRC).toMatch(/kind === "text" \? "dialog" : "alertdialog"/);
    const q = dialogHtml(askSpec("confirm", { title: "T", message: "M" }, "q"));
    expect(q).toContain('aria-labelledby="q-h"');
    expect(q).toContain('aria-describedby="q-m"');
    const bare = dialogHtml(askSpec("tell", { message: "M" }, "b"));
    expect(bare).toContain('aria-labelledby="b-m"');
  });
});

describe("den#133: Den serves it and its pages use it", () => {
  it("/kit/dialog.js and /page-kit/ui/dialog-den.js are served", () => {
    expect(kitAssetFile("/kit/dialog.js", ROOT)).toBe(
      path.join(ROOT, "packages/den-ui/src/dialog.js"),
    );
    expect(
      domainUiFile(
        "/page-kit/ui/dialog-den.js",
        path.join(ROOT, "src/ui/server/public"),
      ),
    ).toBe(path.join(ROOT, "src/page-kit/ui/dialog-den.js"));
  });

  it("finds a native call when one is there (the check can fail)", () => {
    expect(nativeCalls('if (!confirm(`x`)) return;\n// confirm("no")')).toEqual(
      ["confirm"],
    );
    expect(nativeCalls("const v = prompt('a', b); window.alert(1);")).toEqual([
      "prompt",
      "alert",
    ]);
    expect(nativeCalls("await askConfirm({}); x.confirm(1);")).toEqual([]);
  });

  it.each(["local-dev.html", "services.html"])(
    "%s calls no native confirm, prompt or alert",
    (file) => {
      const src = fs.readFileSync(path.join(PUBLIC, file), "utf-8");
      expect(nativeCalls(src)).toEqual([]);
      expect(src).toContain('from "/page-kit/ui/dialog-den.js"');
    },
  );

  it("every dlg.* key the pages use is in Den's en catalog", () => {
    const shell = fs.readFileSync(
      path.join(PUBLIC, "../../../page-frame/ui/shell.js"),
      "utf-8",
    );
    const used = new Set<string>();
    for (const f of [
      "local-dev.html",
      "local-dev-actions.js",
      "services.html",
      "../../../page-kit/ui/dialog-den.js",
    ])
      for (const m of fs
        .readFileSync(path.join(PUBLIC, f), "utf-8")
        .matchAll(/["'](dlg\.[\w.]+)["']/g))
        used.add(m[1]!);
    expect(used.size).toBeGreaterThan(10);
    const missing = [...used].filter((k) => !shell.includes(`"${k}":`));
    expect(missing).toEqual([]);
  });
});

describe("issue 1054: a held action's failure line", () => {
  it("is the error's own message", () => {
    expect(failedLine(new Error("The project is in use."))).toBe(
      "The project is in use.",
    );
    expect(failedLine("Refused.")).toBe("Refused.");
  });
  it("is the kit's words when the error says nothing, in each language", () => {
    for (const e of [undefined, null, {}, new Error(""), "  "])
      expect(failedLine(e)).toBe("That didn't work. Try again.");
    try {
      configureDialog({ lang: () => "es" });
      expect(failedLine(new Error(""))).toBe(DIALOG_WORDS.es.failed);
      configureDialog({ lang: () => "ja" });
      expect(failedLine(null)).toBe(DIALOG_WORDS.ja.failed);
    } finally {
      configureDialog({ lang: () => "en" });
    }
    expect(DIALOG_WORDS.es.failed).not.toBe(DIALOG_WORDS.en.failed);
    expect(DIALOG_WORDS.ja.failed).not.toBe(DIALOG_WORDS.en.failed);
  });
});

describe("the frame's size option", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../../../packages/den-ui/src/dialog.css"),
    "utf-8",
  );
  for (const [size, px] of [
    ["sm", 440],
    ["md", 640],
  ] as const)
    it(`size "${size}" is ${px} px wide, capped by the window`, () => {
      const html = dialogHtml({ kind: "panel", title: "T", size, body: "" });
      const cls = /<dialog[^>]* class="([^"]*)"/.exec(html)![1]!.split(" ");
      const rule = cls
        .map(
          (c) =>
            new RegExp(
              `\\.dk-panel\\.${c}\\s*\\{[^}]*width:\\s*min\\(${px}px, calc\\(100vw - 32px\\)\\)`,
            ),
        )
        .some((re) => re.test(css));
      expect(rule).toBe(true);
    });
  it('size "lg", or none, keeps today\'s 820 px', () => {
    const html = dialogHtml({
      kind: "panel",
      title: "T",
      size: "lg",
      body: "",
    });
    expect(/<dialog[^>]* class="([^"]*)"/.exec(html)![1]).toBe(
      "dk-dlg dk-panel",
    );
  });
});
