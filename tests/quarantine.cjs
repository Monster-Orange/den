"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DEFAULT_FILE = path.join(ROOT, "tests", "quarantine.json");
const DEFAULT_MAX_AGE_DAYS = 14;
const GUARDS = ["security", "approval", "none"];
const CORE_JOURNEY = 2451;

function quarantineMode(env = process.env) {
  const m = (env.DEN_TEST_QUARANTINE ?? "").trim();
  if (m && m !== "exclude" && m !== "only")
    throw new Error(`DEN_TEST_QUARANTINE is exclude or only (got "${m}")`);
  return m;
}

function quarantineFile(env = process.env) {
  const f = (env.DEN_TEST_QUARANTINE_FILE ?? "").trim();
  return f ? path.resolve(ROOT, f) : DEFAULT_FILE;
}

function loadQuarantine(env = process.env) {
  const doc = JSON.parse(fs.readFileSync(quarantineFile(env), "utf-8"));
  if (!doc || !Array.isArray(doc.entries))
    throw new Error(`${quarantineFile(env)}: no "entries" list`);
  return doc;
}

function maxAgeDays(doc, env = process.env) {
  const e = (env.DEN_QUARANTINE_MAX_AGE_DAYS ?? "").trim();
  if (e) {
    if (!/^\d+$/.test(e))
      throw new Error(`DEN_QUARANTINE_MAX_AGE_DAYS is a number (got "${e}")`);
    return Number(e);
  }
  return Number.isInteger(doc.max_age_days)
    ? doc.max_age_days
    : DEFAULT_MAX_AGE_DAYS;
}

function asRegex(test) {
  const m = /^\/(.+)\/([a-z]*)$/s.exec(test);
  return m ? new RegExp(m[1], m[2]) : null;
}

function relPath(file, root = ROOT) {
  const abs = path.isAbsolute(file) ? file : path.join(root, file);
  return path.relative(root, abs).split(path.sep).join("/");
}

function entryMatches(entry, file, fullName, title) {
  if (relPath(entry.file) !== relPath(file)) return false;
  const re = asRegex(entry.test);
  if (re) return re.test(fullName);
  return entry.test === fullName || entry.test === title;
}

function isQuarantined(entries, file, fullName, title) {
  return entries.some((e) => entryMatches(e, file, fullName, title));
}

function quarantinedFiles(entries) {
  return [...new Set(entries.map((e) => relPath(e.file)))].sort();
}

function ageDays(added, today = new Date()) {
  const a = Date.parse(`${added}T00:00:00Z`);
  const t = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  return Math.floor((t - a) / 86400000);
}

function neverQuarantined(e) {
  const file = String(e.file ?? "");
  return (
    e.issue === CORE_JOURNEY ||
    (e.items ?? []).includes(CORE_JOURNEY) ||
    new RegExp(`(^|/)gate/${CORE_JOURNEY}\\.mjs$|-${CORE_JOURNEY}\\.`).test(
      file,
    )
  );
}

function quarantineProblems(doc, today = new Date(), env = process.env) {
  const max = maxAgeDays(doc, env);
  const out = [];
  for (const [i, e] of doc.entries.entries()) {
    const at = `entry ${i} (${e.file ?? "?"} › ${e.test ?? "?"})`;
    if (!e.file || !e.test) out.push(`${at}: needs file and test`);
    if (!Number.isInteger(e.issue) || e.issue <= 0) out.push(`${at}: no issue`);
    if (!GUARDS.includes(e.guards))
      out.push(`${at}: guards is ${GUARDS.join(", ")}`);
    if (neverQuarantined(e))
      out.push(`${at}: core-journey: never quarantined, fix it`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.added ?? "")) {
      out.push(`${at}: added is not YYYY-MM-DD`);
    } else {
      const age = ageDays(e.added, today);
      if (age > max)
        out.push(
          `${at}: ${age} days old, over ${max}: fix it (and remove it with the fix) or delete it`,
        );
    }
    const ev = e.evidence ?? {};
    if (!ev.failed_run || !ev.sha)
      out.push(`${at}: evidence needs failed_run and sha`);
    if (!ev.passed_run && !ev.note)
      out.push(
        `${at}: evidence needs passed_run, or a note saying why there is none`,
      );
    const abs = e.file ? path.join(ROOT, relPath(e.file)) : "";
    if (e.file && !fs.existsSync(abs)) out.push(`${at}: no such file`);
    else if (e.file && e.test && !namesATest(e, testNames(abs)))
      out.push(
        `${at}: names no test in its file (renamed or split?): point it at the test, or remove it`,
      );
  }
  return out;
}

const TEST_CALLS = new Set(["it", "test", "describe"]);
const HOLE = "\u0000";
const ANY_VALUE = "[^\u203a]+";

function testNames(file) {
  const ts = require("typescript");
  const src = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf-8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const title = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
      return [esc(n.text), n.text];
    if (
      ts.isTemplateExpression(n) &&
      !n.head.text &&
      n.templateSpans.every((sp) => !sp.literal.text)
    )
      return null;
    if (ts.isTemplateExpression(n))
      return [
        esc(n.head.text) +
          n.templateSpans
            .map((sp) => `${ANY_VALUE}${esc(sp.literal.text)}`)
            .join(""),
        n.head.text +
          n.templateSpans.map((sp) => `${HOLE}${sp.literal.text}`).join(""),
      ];
    return null;
  };
  const out = [];
  let unknown = false;
  const callee = (e) => {
    while (ts.isPropertyAccessExpression(e)) e = e.expression;
    return ts.isIdentifier(e) ? e.text : "";
  };
  const eachOf = (n) =>
    ts.isCallExpression(n) &&
    ts.isCallExpression(n.expression) &&
    ts.isPropertyAccessExpression(n.expression.expression) &&
    n.expression.expression.name.text === "each" &&
    TEST_CALLS.has(callee(n.expression.expression))
      ? callee(n.expression.expression)
      : "";
  const printf = (t) =>
    t && [
      t[0].replace(/%[sdifjop#]/g, ANY_VALUE),
      t[1].replace(/%[sdifjop#]/g, HOLE),
    ];
  const visit = (n, groups) => {
    const each = eachOf(n);
    if (
      each ||
      (ts.isCallExpression(n) && TEST_CALLS.has(callee(n.expression)))
    ) {
      const arg = n.arguments[0];
      const t = arg ? (each ? printf(title(arg)) : title(arg)) : null;
      if (t === null) {
        unknown = true;
        return;
      }
      if ((each || callee(n.expression)) === "describe") {
        for (const a of n.arguments.slice(1)) visit(a, [...groups, t]);
        return;
      }
      const all = [...groups, t];
      out.push({
        re: new RegExp(`^(${all.map((g) => g[0]).join(" ")}|${t[0]})$`, "s"),
        sample: all.map((g) => g[1]).join(" "),
      });
      return;
    }
    ts.forEachChild(n, (c) => visit(c, groups));
  };
  visit(src, []);
  return unknown ? null : out;
}

function instances(sample, re) {
  const holes = sample.split(HOLE).length - 1;
  if (!holes) return [sample];
  const words = [...new Set(re.source.match(/[A-Za-z0-9_.-]+/g) ?? [])];
  let out = [""];
  const pieces = sample.split(HOLE);
  for (let i = 0; i < pieces.length; i++) {
    out = out.map((o) => o + pieces[i]);
    if (i < holes)
      out = out.flatMap((o) => ["x", ...words].map((w) => o + w)).slice(0, 64);
  }
  return out;
}

function namesATest(entry, names) {
  if (names === null) return true;
  const re = asRegex(entry.test);
  if (re)
    return names.some((n) => instances(n.sample, re).some((x) => re.test(x)));
  return names.some((n) => n.re.test(entry.test));
}

function circusFullName(test) {
  const names = [];
  for (let t = test; t; t = t.parent)
    if (t.name !== "ROOT_DESCRIBE_BLOCK") names.unshift(t.name);
  return names.join(" ");
}

module.exports = {
  DEFAULT_MAX_AGE_DAYS,
  ageDays,
  circusFullName,
  entryMatches,
  isQuarantined,
  loadQuarantine,
  maxAgeDays,
  neverQuarantined,
  quarantineFile,
  quarantineMode,
  quarantineProblems,
  quarantinedFiles,
  relPath,
  testNames,
};
