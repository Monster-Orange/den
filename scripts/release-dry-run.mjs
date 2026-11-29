#!/usr/bin/env node
import * as fs from "node:fs";
import {
  checkKit,
  checkKitQueue,
  KIT_DIR,
  KIT_PKG,
  KitError,
} from "./kit-version.mjs";

const SEMVER = /^\d+\.\d+\.\d+$/;

class Stop extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const note = (s) => process.stderr.write(s + "\n");

function kitVersion() {
  try {
    const kit = checkKit();
    if (kit.publish) checkKitQueue({ version: kit.version });
    return kit.version;
  } catch (e) {
    if (e instanceof KitError) throw new Stop(1, e.message);
    throw e;
  }
}

function plan(tag) {
  const m = /^v(\d+\.\d+\.\d+)-dev\.\d+$/.exec(tag ?? "");
  if (!m)
    throw new Stop(2, `::error::usage: plan v<X.Y.Z>-dev.<N> (got ${tag})`);
  const den = m[1];
  const own = readJson("package.json").version;
  if (own.replace(/-.*$/, "") !== den)
    note(
      `::warning::package.json says ${own}; the tag ${tag} says ${den}: the dry run uses ${den}`,
    );
  const kit = kitVersion();
  const date = new Date().toISOString().slice(0, 10);
  process.stdout.write(`den=${den}\nkit=${kit}\ndate=${date}\n`);
  note(
    `release dry run of ${tag}: Den ${den}, kit ${kit}, changelog dated ${date}`,
  );
}

function setLine(file, text, { after, line, to, what }) {
  const lines = text.split("\n");
  let i = 0;
  if (after) {
    i = lines.findIndex((l) => after.test(l));
    if (i < 0) throw new Stop(1, `::error::${file}: no ${what}`);
  }
  const at = lines.findIndex((l, n) => n >= i && line.test(l));
  if (at < 0) throw new Stop(1, `::error::${file}: no ${what}`);
  lines[at] = lines[at].replace(line, (_m, head) => `${head}${to}"`);
  return lines.join("\n");
}

const VERSION_AT = (indent) => new RegExp(`^(${indent}"version": ")[^"]*"`);

function apply(den, kit, date) {
  if (
    !SEMVER.test(den ?? "") ||
    !SEMVER.test(kit ?? "") ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")
  )
    throw new Stop(
      2,
      "::error::usage: apply <den X.Y.Z> <kit X.Y.Z> <date YYYY-MM-DD>",
    );
  const name = readJson("package.json").name;
  const kitName = readJson(KIT_PKG).name;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const edits = {
    "package.json": (t) =>
      setLine("package.json", t, {
        line: VERSION_AT("  "),
        to: den,
        what: "version",
      }),
    "package-lock.json": (t) => {
      t = setLine("package-lock.json", t, {
        line: VERSION_AT("  "),
        to: den,
        what: "version (line 3)",
      });
      t = setLine("package-lock.json", t, {
        after: /^ {4}"": \{$/,
        line: VERSION_AT("      "),
        to: den,
        what: 'packages[""].version (line 9)',
      });
      return setLine("package-lock.json", t, {
        after: new RegExp(`^ {4}"${esc(KIT_DIR)}": \\{$`),
        line: VERSION_AT("      "),
        to: kit,
        what: `packages["${KIT_DIR}"].version`,
      });
    },
    "examples/distribution/package.json": (t) =>
      setLine("examples/distribution/package.json", t, {
        line: new RegExp(`^(\\s*"${esc(name)}": ")[^"]*"`),
        to: den,
        what: `dependency on ${name}`,
      }),
    [KIT_PKG]: (t) =>
      setLine(KIT_PKG, t, { line: VERSION_AT("  "), to: kit, what: "version" }),
  };
  const out = {};
  for (const [file, edit] of Object.entries(edits))
    out[file] = edit(fs.readFileSync(file, "utf8"));
  const log = fs.readFileSync("CHANGELOG.md", "utf8");
  const heading = new RegExp(`^(## \\[${esc(den)}\\] - )unreleased$`, "im");
  if (heading.test(log))
    out["CHANGELOG.md"] = log.replace(heading, `$1${date}`);
  else
    note(
      `::warning::CHANGELOG.md has no "## [${den}] - unreleased" entry: its date is left as it is`,
    );
  for (const [file, t] of Object.entries(out)) fs.writeFileSync(file, t);
  const lock = readJson("package-lock.json");
  const got = {
    "package.json": readJson("package.json").version,
    "package-lock.json": lock.version,
    'package-lock.json packages[""]': lock.packages?.[""]?.version,
    [`package-lock.json packages["${KIT_DIR}"]`]:
      lock.packages?.[KIT_DIR]?.version,
    "examples/distribution/package.json": readJson(
      "examples/distribution/package.json",
    ).dependencies?.[name],
    [KIT_PKG]: readJson(KIT_PKG).version,
  };
  for (const [where, v] of Object.entries(got)) note(`${where}: ${v}`);
  note(`release dry run: Den ${den}, ${kitName} ${kit}`);
}

try {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "plan") plan(args[0]);
  else if (cmd === "apply") apply(args[0], args[1], args[2]);
  else
    throw new Stop(
      2,
      "::error::usage: release-dry-run.mjs plan <tag> | apply <den> <kit> <date>",
    );
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  process.stderr.write(e.message + "\n");
  process.exit(e.code);
}
