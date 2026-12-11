#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { orgHitsWide, orgPatterns } from "./org-names.js";

const [flag, tree] = process.argv.slice(2);
if (flag === "--tree" && !tree) {
  console.error("usage: org-name-gate.mjs [--tree <commit>]");
  process.exit(2);
}
const patterns = orgPatterns();
if (patterns.length === 0) {
  console.error(
    "org-name gate: no patterns (set DEN_ORG_NAMES or DEN_ORG_NAMES_FILE)",
  );
  process.exit(2);
}

function treeFiles(commit) {
  const list = execFileSync("git", ["ls-tree", "-r", "-z", commit], {
    encoding: "utf-8",
    maxBuffer: 1 << 28,
  })
    .split("\0")
    .filter(Boolean)
    .map((l) => {
      const [meta, file] = l.split("\t");
      const [, type, oid] = meta.split(" ");
      return { type, oid, file };
    })
    .filter((e) => e.type === "blob");
  const out = execFileSync("git", ["cat-file", "--batch"], {
    input: list.map((e) => e.oid).join("\n") + "\n",
    maxBuffer: 1 << 30,
  });
  const texts = new Map();
  let at = 0;
  for (const e of list) {
    const nl = out.indexOf(10, at);
    const size = Number(out.subarray(at, nl).toString().split(" ")[2]);
    texts.set(e.file, out.subarray(nl + 1, nl + 1 + size).toString("utf-8"));
    at = nl + 1 + size + 1;
  }
  return texts;
}
const fromTree = flag === "--tree" ? treeFiles(tree) : null;
const read = (file) =>
  fromTree ? (fromTree.get(file) ?? "") : readFileSync(file, "utf-8");

const pkg = JSON.parse(read("package.json") || "{}");
const run = (v) =>
  String(v ?? "")
    .replace(/[\s_-]+/g, "")
    .toLowerCase();
const [, scope = "", pkgName = ""] =
  /^@([^/]+)\/(.+)$/.exec(String(pkg.name ?? "")) ?? [];
const [, owner = "", repo = ""] =
  /github\.com[/:]([^/]+)\/([^/.]+)/.exec(
    String(pkg.repository?.url ?? pkg.repository ?? ""),
  ) ?? [];
const author = typeof pkg.author === "string" ? pkg.author : pkg.author?.name;
const coords = [
  scope && `@${run(scope)}/${run(pkgName)}`,
  owner && `${run(owner)}/${run(repo)}`,
].filter(Boolean);
const publisher = [...coords, run(author), run(scope), run(owner)].filter(
  Boolean,
);
const shown = (file) =>
  /^src\/(ui\/server\/public|[^/]+\/ui)\//.test(file) ||
  file.startsWith("packages/den-ui/src/");

const files = fromTree
  ? [...fromTree.keys()]
  : execFileSync("git", ["ls-files", "-z"], { encoding: "utf-8" })
      .split("\0")
      .filter(Boolean);
const BUILT_IN_HUB = {
  file: "src/hub-link/hub-url.ts",
  sha256: "702e99a4089f811d56f9494bd44d889b6b36e75de3d4e605c6c418d656a25175",
};
const builtInHub = (file, line) =>
  file === BUILT_IN_HUB.file &&
  createHash("sha256").update(line).digest("hex") === BUILT_IN_HUB.sha256;
let hits = 0;
for (const file of files) {
  let text;
  try {
    text = read(file);
  } catch {
    continue;
  }
  if (text.includes("\0")) continue;
  const lines = [file, ...text.split("\n")];
  lines.forEach((line, i) => {
    if (i > 0 && builtInHub(file, line)) return;
    const allowed = shown(file) ? coords : publisher;
    for (const { index } of orgHitsWide(line, patterns, allowed)) {
      hits++;
      console.log(
        `${file}:${i === 0 ? "(path)" : i} matches pattern #${index}`,
      );
    }
  });
}
if (hits) {
  console.error(`org-name gate: ${hits} hit(s)`);
  process.exit(1);
}
console.log(`org-name gate: ${files.length} files clean`);
