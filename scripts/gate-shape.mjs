#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

export function checkGateModule(file, mod) {
  const out = [];
  const m = /^(\d+)\.mjs$/.exec(file);
  if (!m) return [`${file}: the name is not <issue number>.mjs`];
  if (mod.issue !== Number(m[1]))
    out.push(`${file}: issue is ${mod.issue}, the file name says ${m[1]}`);
  if (!Array.isArray(mod.clauses) || mod.clauses.length === 0)
    out.push(`${file}: clauses is empty (name each clause it proves)`);
  for (const fn of ["setup", "run", "expect"])
    if (typeof mod[fn] !== "function")
      out.push(`${file}: ${fn} is not a function`);
  if (typeof mod.expect === "function" && mod.expect.length > 1)
    out.push(
      `${file}: expect takes one argument, the result (the harness calls expect(result)); it declares ${mod.expect.length}`,
    );
  if ("teardown" in mod && typeof mod.teardown !== "function")
    out.push(`${file}: teardown is not a function`);
  if ("matrix" in mod) {
    const m = mod.matrix ?? {};
    const browsers = Array.isArray(m.browsers) ? m.browsers : [];
    const widths = Array.isArray(m.widths) ? m.widths : [];
    if (!browsers.length || browsers.some((b) => !BROWSERS.includes(b)))
      out.push(`${file}: matrix.browsers must list ${BROWSERS.join(" or ")}`);
    if (!widths.length || widths.some((w) => !Number.isInteger(w) || w < 200))
      out.push(`${file}: matrix.widths must be widths in px (200 or more)`);
  }
  if (
    "timeoutMs" in mod &&
    !(Number.isInteger(mod.timeoutMs) && mod.timeoutMs > 0)
  )
    out.push(`${file}: timeoutMs is not a positive whole number`);
  if ("items" in mod) {
    const items = Array.isArray(mod.items) ? mod.items : [];
    if (!items.includes(mod.issue))
      out.push(`${file}: items must list its own issue (${mod.issue})`);
    if (!items.every((n) => Number.isInteger(n) && n > 0))
      out.push(`${file}: items must be issue numbers (whole numbers above 0)`);
  }
  return out;
}

const ITEMS_LINE = /^export const items = \[[0-9, ]*\];?$/m;

const HOST_FETCH_AT_URL =
  /(?<![\w.$])fetch\(\s*(?:ctx\.url\b|`\$\{\s*ctx\.url\s*\}|new URL\([^()]*?,\s*ctx\.url\s*\))/g;

const SKIP_LITERAL =
  /\bskip\s*(?::|=(?!=))\s*(?:"([^"\n]*)"|'([^'\n]*)'|([A-Z][A-Z0-9_]*)\b)/g;

export function checkGateSource(file, src) {
  const out = [];
  const text = String(src);
  if (/^export const items\b/m.test(text) && !ITEMS_LINE.test(text))
    out.push(
      `${file}: items must be on one line, \`export const items = [${/^(\d+)/.exec(file)?.[1]}, …];\` (the bed reads it from the source)`,
    );
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(HOST_FETCH_AT_URL)) {
    out.push(
      `${file}: line ${lineOf(m.index)}: a plain fetch against ctx.url runs on the host and reaches the live edge; use ctx.hostUrl (or ctx.fetch)`,
    );
  }
  const bad = new Map();
  for (const m of text.matchAll(SKIP_LITERAL)) {
    let at = m.index;
    let reason = m[1] ?? m[2];
    if (m[3]) {
      const c = new RegExp(
        `\\bconst\\s+${m[3]}\\s*=\\s*(?:"([^"\\n]*)"|'([^'\\n]*)')`,
      ).exec(text);
      if (!c) continue;
      at = c.index;
      reason = c[1] ?? c[2];
    }
    if (SKIP.test(reason)) continue;
    bad.set(`${lineOf(at)}\0${reason}`, [lineOf(at), reason]);
  }
  for (const [line, reason] of [...bad.values()].sort((a, b) => a[0] - b[0]))
    out.push(
      `${file}: line ${line}: skip reason ${JSON.stringify(reason)} is not "person" or "needs-<thing>" (put the words in why)`,
    );
  return out;
}

const BROWSERS = ["chromium", "webkit"];
const SKIP = /^(person|needs-[a-z0-9][a-z0-9-]*)$/;

export function checkRows(rows, clauses) {
  if (!Array.isArray(rows)) return ["expect did not return a list"];
  const out = [];
  const seen = new Set();
  for (const [i, r] of rows.entries()) {
    const at = `row ${i + 1}`;
    if (!clauses.includes(r?.clause))
      out.push(`${at}: clause "${r?.clause}" is not one of clauses`);
    else if (seen.has(r.clause))
      out.push(`${at}: clause "${r.clause}" is answered more than once`);
    else seen.add(r.clause);
    if (r?.ok === null) {
      if (!SKIP.test(String(r.skip ?? "")))
        out.push(`${at}: ok null needs skip "person" or "needs-<thing>"`);
    } else if (typeof r?.ok !== "boolean")
      out.push(`${at}: ok is not true, false or null`);
    else if ("skip" in r) out.push(`${at}: skip only goes with ok null`);
    if (
      "evidence" in r &&
      !(
        Array.isArray(r.evidence) &&
        r.evidence.every((e) => typeof e === "string")
      )
    )
      out.push(`${at}: evidence is not a list of names`);
  }
  for (const c of clauses)
    if (!rows.some((r) => r?.clause === c))
      out.push(`clause "${c}" has no row`);
  return out;
}

export async function checkGateDir(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".mjs"))
    .sort()) {
    try {
      out.push(
        ...checkGateModule(
          f,
          await import(pathToFileURL(path.resolve(dir, f)).href),
        ),
      );
      if (/^\d+\.mjs$/.test(f))
        out.push(
          ...checkGateSource(f, fs.readFileSync(path.resolve(dir, f), "utf-8")),
        );
    } catch (e) {
      out.push(
        `${f}: does not load (${String(e?.message ?? e).split("\n")[0]})`,
      );
    }
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const problems = await checkGateDir(process.argv[2] ?? "gate");
  console.log(JSON.stringify(problems));
  process.exit(problems.length ? 1 : 0);
}
