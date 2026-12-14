import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vm from "vm";
import { domainDirs, sourceFiles } from "../helpers/source-dirs.js";
import ts from "typescript";
import { UI_LANGUAGES } from "../../../src/shared/ui-language.js";
import { EN_FALLBACK as TOPBAR_EN } from "../../../src/page-frame/ui/topbar.js";
import { EN_FALLBACK as APPEARANCE_EN } from "../../../src/ui/server/public/appearance.js";
import { EN_FALLBACK as PICKER_EN } from "../../../src/ui/server/public/workspace-picker.js";
import { DEN_SETTINGS } from "../../../src/settings/ui/settings-registry.js";
import { browserEntries } from "../helpers/browser-files.js";

const ENGINE = path.resolve(__dirname, "../../..");
const PUBLIC = path.join(ENGINE, "src", "ui", "server", "public");
const read = (f: string) => fs.readFileSync(path.join(PUBLIC, f), "utf-8");

const WORD: Record<string, RegExp> = {
  en: /\bworkspaces?\b/i,
  es: /\bespacios? de trabajo\b|\bespacio\b|\bworkspaces?\b/i,
  ja: /ワークスペース|\bworkspaces?\b/i,
};
const ANY = new RegExp(
  Object.values(WORD)
    .map((r) => r.source)
    .join("|"),
  "i",
);

function withoutCode(s: string): string {
  return s
    .replace(/`[^`]*`/g, " ")
    .replace(/\{\w+\}/g, " ")
    .replace(/--?workspaces?\b/gi, " ")
    .replace(/\bworkspaces?\.ya?ml\b/gi, " ")
    .replace(/\bdefaults\.workspaces?\b/gi, " ")
    .replace(/\.code-workspace\b/gi, " ")
    .replace(/\/api\/workspaces?\b[^\s"']*/gi, " ")
    .replace(/(?:\{cli\}|<cli>|\$\{cli\}|\bden|\bacme)\s+workspaces?\b/gi, " ")
    .replace(/__DEN_CLI__ config \S+/g, " ")
    .replace(/^\s{2,}workspace(?= [a-z<[])/gim, " ");
}

function codeForms(s: string): string {
  return s
    .replace(/\\?["']workspaces?\\?["']/g, " ")
    .replace(/\bmcp --call workspaces?\b/g, " ")
    .replace(/\bworkspace_\w+/g, " ")
    .replace(/^workspace seed$/, " ")
    .replace(
      /<stack> ?-<stack workspace>|\(config\/local\/workspaces\.yml\)/g,
      " ",
    )
    .replace(/^# .*$/, " ");
}

function sourceProse(
  file: string,
  src = fs.readFileSync(file, "utf-8"),
  firstLine = 1,
): { line: number; text: string }[] {
  const sf = ts.createSourceFile(
    file,
    src,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS,
  );
  const out: { line: number; text: string }[] = [];
  const push = (n: ts.Node, text: string) => {
    const t = withoutCode(text).trim();
    if (!/[A-Za-z]+\s+[A-Za-z]+/.test(t) && !/^[A-Z][a-z]+$/.test(t)) return;
    out.push({
      line: sf.getLineAndCharacterOfPosition(n.getStart()).line + firstLine,
      text,
    });
  };
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isLiteralTypeNode(n)) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const p = n.parent;
      const isKey =
        (ts.isPropertyAssignment(p) && p.name === n) ||
        ts.isElementAccessExpression(p);
      if (!isKey) push(n, n.text);
      return;
    }
    if (ts.isTemplateExpression(n)) {
      let text = n.head.text;
      for (const span of n.templateSpans) {
        text += /\b(?:cli|bin)\b/.test(span.expression.getText(sf))
          ? "den"
          : " ";
        text += span.literal.text;
      }
      push(n, text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function markdownProse(md: string): string {
  return withoutCode(
    md
      .replace(/^(```|~~~)[\s\S]*?^\1/gm, (m) =>
        "\n".repeat(m.split("\n").length - 1),
      )
      .replace(/\]\([^)]*\)/g, "]")
      .replace(/^\[[^\]]+\]:\s*\S+.*$/gm, " ")
      .replace(/\b(?:src|href|id|name)="[^"]*"/g, " "),
  );
}

function hits(where: string, text: string, word: RegExp): string[] {
  return withoutCode(text)
    .split("\n")
    .filter((l) => word.test(l))
    .map((l) => `${where}: ${l.trim().slice(0, 160)}`);
}

function catalogs(): Record<string, Record<string, string>> {
  const window: Record<string, unknown> = {};
  const document = {
    getElementById: () => null,
    documentElement: { lang: "en" },
    addEventListener: () => {},
  };
  const ctx = vm.createContext({ window, document, Intl });
  for (const f of [
    ...UI_LANGUAGES.filter((l) => l !== "en").map((l) => `i18n/${l}.js`),
    "../../../page-frame/ui/shell.js",
  ])
    try {
      vm.runInContext(read(f), ctx, { filename: f });
    } catch {
      /* empty */
    }
  return window.denMessages as Record<string, Record<string, string>>;
}

function visible(html: string): string {
  const body = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const attrs = [
    ...body.matchAll(
      /\s(?:title|aria-label|placeholder|alt)\s*=\s*"([^"]*)"/gi,
    ),
  ].map((m) => m[1]);
  const text = body.replace(/<[^>]*>/g, "\n");
  return [text, ...attrs].join("\n");
}

function scriptProse(
  file: string,
  src: string,
): { line: number; text: string }[] {
  const scripts = file.endsWith(".html")
    ? [...src.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/gi)].map((m) => ({
        code: m[2],
        line: src.slice(0, (m.index ?? 0) + m[1].length).split("\n").length,
      }))
    : [{ code: src, line: 1 }];
  return scripts.flatMap(({ code, line }) =>
    sourceProse(file.replace(/\.html$/, ".js"), code, line).map((p) => ({
      line: p.line,
      text: p.text.replace(
        /<[^>]*>/g,
        (tag) =>
          ` ${[
            ...tag.matchAll(
              /\s(?:title|aria-label|placeholder|alt)\s*=\s*"([^"]*)"/gi,
            ),
          ]
            .map((m) => m[1])
            .join(" ")} `,
      ),
    })),
  );
}

describe("no 'workspace' where people read (H5 wording)", () => {
  it.each(UI_LANGUAGES)("the %s catalog", (lang) => {
    const cat = catalogs()[lang] ?? {};
    const word = WORD[lang] ?? ANY;
    const found = Object.entries(cat).flatMap(([k, v]) =>
      hits(k, String(v), word),
    );
    expect(found).toEqual([]);
  });

  it("the modules' English fallbacks", () => {
    const found = Object.entries({
      ...TOPBAR_EN,
      ...APPEARANCE_EN,
      ...PICKER_EN,
    }).flatMap(([k, v]) => hits(k, String(v), WORD.en));
    expect(found).toEqual([]);
  });

  it("Settings' labels and help", () => {
    const found: string[] = [];
    const walk = (v: unknown, at: string) => {
      if (typeof v === "string") found.push(...hits(at, v, WORD.en));
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) {
          if (
            /^(id|key|keys|keywords|category|path|configKey|scope|kind|type)$/.test(
              k,
            )
          )
            continue;
          walk(x, `${at}.${k}`);
        }
    };
    walk(DEN_SETTINGS, "settings");
    expect(found).toEqual([]);
  });

  it("the pages' visible text", () => {
    const found = browserEntries(PUBLIC)
      .filter((f) => f.endsWith(".html"))
      .flatMap((f) => hits(f, visible(read(f)), ANY));
    expect(found).toEqual([]);
  });

  it("the text the pages' scripts build", () => {
    const found = browserEntries(PUBLIC)
      .filter(
        (f) =>
          (f.endsWith(".js") && f !== "../../../page-frame/ui/shell.js") ||
          f.endsWith(".html"),
      )
      .flatMap((f) =>
        scriptProse(f, read(f)).flatMap((p) =>
          hits(`${f}:${p.line}`, p.text.replace(/\n/g, " "), WORD.en),
        ),
      );
    expect(found).toEqual([]);
  });

  it("the built-in personas", () => {
    const pack = path.join(ENGINE, "src", "shared", "agents", "came-with-den");
    const found = fs
      .readdirSync(pack)
      .filter((f) => f.endsWith(".md"))
      .flatMap((f) =>
        hits(
          `came-with-den/${f}`,
          fs.readFileSync(path.join(pack, f), "utf-8"),
          WORD.en,
        ),
      );
    expect(found).toEqual([]);
  });

  it("the README and docs' prose", () => {
    const files = [
      "README.md",
      ...fs
        .readdirSync(path.join(ENGINE, "docs"))
        .filter((f) => f.endsWith(".md"))
        .map((f) => `docs/${f}`),
    ];
    const found = files.flatMap((f) =>
      markdownProse(fs.readFileSync(path.join(ENGINE, f), "utf-8"))
        .split("\n")
        .map((l, i) => [i + 1, l] as const)
        .filter(([, l]) => WORD.en.test(l))
        .map(([n, l]) => `${f}:${n}: ${l.trim().slice(0, 160)}`),
    );
    expect(found).toEqual([]);
  });

  const KNOWN_MESSAGES = new Set([
    "src/gate/pillars/browser/setup.ts: Ensure the repo is in your active workspace or registered via make register-repos,",
    "src/gate/pillars/security/run.ts: . Add the repo to the active workspace and check the security:",
  ]);
  it.each([
    ["src/ui/server", false],
    ["src/ui/mcp", false],
    ["src/ui/cli", true],
    ["src/shared", true],
    ...domainDirs(ENGINE).map((d): [string, boolean] => [
      path.relative(ENGINE, d),
      true,
    ]),
  ])("the messages in %s", (dir, deep) => {
    const root = path.join(ENGINE, dir);
    const files = (
      fs.readdirSync(root, { recursive: deep }) as string[]
    ).filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"));
    const found = files.flatMap((f) =>
      sourceProse(path.join(root, f)).flatMap((p) =>
        hits(`${dir}/${f}:${p.line}`, codeForms(p.text), WORD.en),
      ),
    );
    expect(
      found.filter((h) => !KNOWN_MESSAGES.has(h.replace(/:\d+: /, ": "))),
    ).toEqual([]);
  });

  describe("the CLI's help", () => {
    let tmp = "";
    let root = "";
    beforeAll(() => {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-words-"));
      root = path.join(tmp, "den");
      fs.mkdirSync(path.join(root, "config"), { recursive: true });
      fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
      fs.writeFileSync(
        path.join(root, "config", "den.yml"),
        "environments: [local]\n",
      );
    });
    afterAll(() => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    });
    const help = (args: string[]) => {
      const r = spawnSync(path.join(ENGINE, "bin", "den"), args, {
        cwd: root,
        encoding: "utf-8",
        input: "",
        env: {
          ...process.env,
          DEN_ROOT: root,
          DEN_HOME: path.join(tmp, "home"),
          DEN_DAEMONS_FILE: path.join(tmp, "daemons.json"),
          PORT: "1",
          FORCE_COLOR: "0",
          NO_COLOR: "1",
        },
        timeout: 60_000,
      });
      return `${r.stdout}${r.stderr}`;
    };
    it.each([
      [["--help"]],
      [["workspace", "--help"]],
      [["agents", "--help"]],
      [["sessions", "--help"]],
      [["repo", "--help"]],
      [["web", "--help"]],
      [["onboard", "--help"]],
      [["usage", "--help"]],
    ])(
      "den %j",
      (args) => {
        expect(hits(args.join(" "), help(args), WORD.en)).toEqual([]);
      },
      60_000,
    );
  });
});

const SESSION: Record<string, RegExp> = {
  en: /\bsessions?\b/i,
  es: /\bsesi[oó]n(?:es)?\b/i,
  ja: /セッション/,
};
const SESSION_KEPT: Record<string, string> = {
  "lock.saved": "Den's own run",
  "lock.savedTo": "Den's own run",
  "lock.saveFailed": "Den's own run",
  "ag.noHost": "the session host, a process",
  "ag.where.bgTip": "the macOS desktop login session",
};
const SIGN_IN_ES =
  /\b(?:inici[a-záéíóú]*|cerrar|cierre)(?: de)?(?: la)? sesi[oó]n(?:es)?\b|\bsesi[oó]n iniciada\b|\bla sesi[oó]n se mantiene\b/gi;

describe("no 'session' for an agent or a terminal (LOGICAL-ERD)", () => {
  it.each(UI_LANGUAGES)("the %s catalog", (lang) => {
    const cat = catalogs()[lang] ?? {};
    const word = SESSION[lang] ?? SESSION.en;
    const found = Object.entries(cat)
      .filter(([k]) => !(k in SESSION_KEPT))
      .flatMap(([k, v]) =>
        hits(
          k,
          lang === "es" ? String(v).replace(SIGN_IN_ES, " ") : String(v),
          word,
        ),
      );
    expect(found).toEqual([]);
  });

  it("the modules' English fallbacks", () => {
    const found = Object.entries({
      ...TOPBAR_EN,
      ...APPEARANCE_EN,
      ...PICKER_EN,
    }).flatMap(([k, v]) => hits(k, String(v), SESSION.en));
    expect(found).toEqual([]);
  });

  it("what's kept still says it, so the list stays honest", () => {
    const en = catalogs().en ?? {};
    for (const k of Object.keys(SESSION_KEPT))
      expect(`${k}: ${en[k]}`).toMatch(SESSION.en);
  });
});

const KNOWN_WS = new Set([
  "src/agents/lifecycle-cli.ts|link: `/agents?ws=${encodeURIComponent(ws)}`,",
  "src/agents/relaunch-cli.ts|link: `/agents?ws=${encodeURIComponent(rec.workspace)}`,",
  "src/agents/ticks-cli.ts|link: `/agents?ws=${encodeURIComponent(rec.workspace)}`,",
]);

describe("links say ?project=, never ?ws= (#80)", () => {
  it("no page link Den builds names ?ws=", () => {
    const files = [
      ...browserEntries(PUBLIC)
        .filter((f) => /\.(js|html)$/.test(f))
        .map((f) => path.join(PUBLIC, f)),
      ...sourceFiles(path.join(ENGINE, "src", "ui", "server"), {
        match: /\.ts$/,
        domains: true,
        root: ENGINE,
      }),
    ];
    const found: string[] = [];
    for (const f of files)
      fs.readFileSync(f, "utf-8")
        .split("\n")
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
          const code = line.replace(/\/\/.*$/, "");
          const builds =
            /[?&]ws=/.test(code.replace(/\/api\/[^"'`\s]*[?&]ws=/g, "")) ||
            /searchParams\.set\(\s*["']ws["']/.test(code);
          const rel = path.relative(ENGINE, f);
          if (builds && !KNOWN_WS.has(`${rel}|${line.trim()}`))
            found.push(`${rel}:${i + 1}`);
        });
    expect(found).toEqual([]);
  });
});
