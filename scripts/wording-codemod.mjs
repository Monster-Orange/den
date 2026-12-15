#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vm from "node:vm";
import { fileURLToPath } from "node:url";
import { codeOnly, countIn, scan } from "./brittle-ratchet.mjs";

export const HELPER = "tests/unit/server/helpers/en-catalog.ts";
export const KINDS = [
  "exact",
  "ambiguous",
  "substring",
  "template",
  "none",
  "browserSide",
  "regex",
  "classLine",
];
const CATALOG = "src/ui/server/public/i18n/en.js";
const IN_PAGE =
  /(?:\bevaluate|\$\$?eval|\bwaitForFunction|\baddInitScript|\bevaluateHandle)\s*$/;
const USAGE =
  "usage: node scripts/wording-codemod.mjs [--apply] [--area unit|browser] [--limit N] [--json] [--root DIR] [file...]";

export function enCatalogOf(root) {
  const window = {};
  try {
    vm.runInContext(
      fs.readFileSync(path.join(root, CATALOG), "utf8"),
      vm.createContext({
        window,
        document: {
          getElementById: () => null,
          documentElement: { lang: "en" },
          addEventListener: () => {},
        },
        Intl,
      }),
    );
  } catch (e) {
    if (!window.denMessages?.en) throw e;
  }
  const en = window.denMessages.en;
  const byText = new Map();
  const values = [];
  const templates = [];
  for (const [k, v] of Object.entries(en)) {
    if (typeof v !== "string") continue;
    if (!byText.has(v)) byText.set(v, []);
    byText.get(v).push(k);
    values.push(v);
    if (/\{\w+\}/.test(v) && v.replace(/\{\w+\}/g, "").trim().length >= 6)
      templates.push(
        new RegExp(
          `^${v
            .split(/\{\w+\}/)
            .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
            .join(".+?")}$`,
        ),
      );
  }
  return { byText, values, templates };
}

const unescape = (raw) => raw.replace(/\\(.)/g, "$1");

export function classify(raw, quote, cat) {
  if (quote === "/") return { kind: "regex" };
  const text = unescape(raw);
  const keys = cat.byText.get(text);
  if (keys?.length === 1) return { kind: "exact", key: keys[0] };
  if (keys) return { kind: "ambiguous" };
  if (text.length >= 8 && cat.values.some((v) => v.includes(text)))
    return { kind: "substring" };
  if (cat.templates.some((re) => re.test(text))) return { kind: "template" };
  return { kind: "none" };
}

function inPage(code, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0 && at - i < 6000; i--) {
    const c = code[i];
    if (c === ")" || c === "}" || c === "]") depth++;
    else if (c === "(" || c === "{" || c === "[") {
      if (depth > 0) {
        depth--;
        continue;
      }
      if (c === "(" && IN_PAGE.test(code.slice(Math.max(0, i - 40), i)))
        return true;
    }
  }
  return false;
}

function plainMatch(src, at, raw) {
  return (
    !/(?<!\\)[.*+?^$()[\]{}|]/.test(raw) &&
    !/[a-z]/i.test(src[at + raw.length + 2] ?? "") &&
    /\btoMatch\s*\(\s*$/.test(src.slice(Math.max(0, at - 40), at))
  );
}

export function hitsIn(src, file, cat) {
  const counted = new Set(countIn(src, file, []).englishAsserts);
  const lits = [];
  scan(src, lits);
  const code = codeOnly(src);
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") starts.push(i + 1);
  const seen = new Set();
  const out = [];
  for (const l of lits) {
    if (!counted.has(l.line)) continue;
    const id = `${l.at}\u0000${l.text}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const lineText = src.slice(starts[l.at - 1], starts[l.at] ?? src.length);
    const quote = ['"', "'", "`", "/"].find((q) =>
      lineText.includes(`${q}${l.text}${q}`),
    );
    const at = starts[l.at - 1] + lineText.indexOf(`${quote}${l.text}${quote}`);
    const c =
      quote && inPage(code, at)
        ? { kind: "browserSide" }
        : classify(
            l.text,
            quote === "/" && plainMatch(src, at, l.text) ? '"' : quote,
            cat,
          );
    if (c.kind === "exact" && scan(lineText).classSelectors.length)
      c.kind = "classLine";
    out.push({ line: l.at, raw: l.text, quote, ...c });
  }
  return out;
}

function importLine(file) {
  let rel = path
    .relative(path.dirname(file), HELPER)
    .split(path.sep)
    .join("/")
    .replace(/\.ts$/, ".js");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return { rel, line: `import { enText } from "${rel}";` };
}

function addImport(src, file) {
  const { rel, line } = importLine(file);
  const lines = src.split("\n");
  const has = lines.findIndex(
    (l) => l.includes(`from "${rel}"`) && l.startsWith("import {"),
  );
  if (has >= 0) {
    if (/\benText\b/.test(lines[has])) return src;
    lines[has] = lines[has].replace("import {", "import { enText,");
    return lines.join("\n");
  }
  let end = -1;
  let open = false;
  for (let i = 0; i < lines.length; i++) {
    if (!open && /^import\b/.test(lines[i])) open = true;
    if (open && /;\s*$/.test(lines[i])) {
      open = false;
      end = i;
    }
    if (!open && end >= 0 && lines[i].trim() && !/^import\b/.test(lines[i]))
      break;
  }
  lines.splice(end + 1, 0, line);
  return lines.join("\n");
}

export function rewrite(src, file, hits) {
  const lines = src.split("\n");
  let converted = 0;
  for (const h of hits) {
    if (h.kind !== "exact") continue;
    const token = `${h.quote}${h.raw}${h.quote}`;
    const l = lines[h.line - 1];
    if (l.split(token).length !== 2) continue;
    lines[h.line - 1] = l.replace(token, `enText(${JSON.stringify(h.key)})`);
    converted++;
  }
  if (!converted) return { src, converted };
  return { src: addImport(lines.join("\n"), file), converted };
}

export const areaOf = (file) => (/\.browser\./.test(file) ? "browser" : "unit");

function testFiles(root) {
  const r = spawnSync("git", ["ls-files", "--", "tests"], {
    cwd: root,
    encoding: "utf8",
  });
  const listed =
    r.status === 0 ? r.stdout.split("\n").filter(Boolean) : walk(root, "tests");
  return listed
    .filter(
      (f) => /\.(?:test|browser)\.[cm]?[jt]sx?$/.test(f) || /\.test\./.test(f),
    )
    .filter((f) => f !== HELPER)
    .sort();
}

function walk(root, rel) {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, rel), {
    withFileTypes: true,
  })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) out.push(...walk(root, r));
    else out.push(r);
  }
  return out;
}

export function run(root, o) {
  const cat = enCatalogOf(root);
  const kinds = Object.fromEntries(KINDS.map((k) => [k, 0]));
  const areas = {};
  const files = {};
  let converted = 0;
  let budget = o.limit ?? Infinity;
  for (const file of o.files.length ? o.files : testFiles(root)) {
    const full = path.join(root, file);
    const src = fs.readFileSync(full, "utf8");
    const hits = hitsIn(src, file, cat);
    const area = areaOf(file);
    areas[area] ??= Object.fromEntries(KINDS.map((k) => [k, 0]));
    for (const h of hits) {
      kinds[h.kind]++;
      areas[area][h.kind]++;
    }
    if (!o.apply || budget <= 0 || (o.area && o.area !== area)) continue;
    const exact = hits.filter((h) => h.kind === "exact").slice(0, budget);
    const r = rewrite(src, file, exact);
    if (!r.converted) continue;
    fs.writeFileSync(full, r.src);
    budget -= r.converted;
    converted += r.converted;
    files[file] = { converted: r.converted };
  }
  return { kinds, areas, converted, files };
}

function parseArgs(argv) {
  const o = { apply: false, json: false, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") o.apply = true;
    else if (a === "--json") o.json = true;
    else if (a === "--root") o.root = argv[++i];
    else if (a === "--area") {
      o.area = argv[++i];
      if (o.area !== "unit" && o.area !== "browser")
        throw new Error(`--area takes unit or browser, not ${o.area}`);
    } else if (a === "--limit") {
      o.limit = Number(argv[++i]);
      if (!Number.isInteger(o.limit) || o.limit < 1)
        throw new Error("--limit takes a whole number above 0");
    } else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else o.files.push(a);
  }
  return o;
}

function main(argv) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error(`wording-codemod: ${e.message}\n${USAGE}`);
    return 2;
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(o.root ?? path.join(here, ".."));
  const r = run(root, o);
  if (o.json) {
    console.log(JSON.stringify(r, null, 2));
    return 0;
  }
  const total = Object.values(r.kinds).reduce((a, b) => a + b, 0);
  console.log(`wording-codemod: ${total} English assert literal(s) in tests`);
  for (const k of KINDS) console.log(`  ${k}: ${r.kinds[k]}`);
  for (const [a, c] of Object.entries(r.areas))
    console.log(
      `  ${a}: ${c.exact} exact of ${Object.values(c).reduce((x, y) => x + y, 0)}`,
    );
  if (o.apply)
    console.log(
      `wording-codemod: converted ${r.converted} in ${Object.keys(r.files).length} file(s)`,
    );
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
