#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const LIMIT = 140;

export function summarize(parts, root) {
  const red = [];
  const missing = [];
  let files = 0;
  for (const { part, json } of parts) {
    if (!json || !Array.isArray(json.testResults)) {
      missing.push(String(part));
      continue;
    }
    for (const r of json.testResults) {
      files++;
      if (r.status !== "failed") continue;
      const failed = (r.assertionResults ?? [])
        .filter((a) => a.status === "failed")
        .map((a) => a.fullName);
      const first = String(r.message ?? "")
        .trim()
        .split("\n")[0];
      red.push({
        file: path.relative(root, r.name),
        tests: failed.length ? failed : first ? [first] : [],
      });
    }
  }
  red.sort((a, b) => a.file.localeCompare(b.file));
  return { files, red, missing, gaps: red.length + missing.length };
}

export function resultOf(s) {
  const gaps = [
    ...s.red.map((r) => ({ file: r.file, tests: r.tests })),
    ...s.missing.map((part) => ({ part })),
  ];
  if (gaps.length)
    return { state: "failure", kind: "gaps", files: s.files, gaps };
  if (!s.files) return { state: "failure", kind: "empty", files: 0, gaps };
  return { state: "success", kind: "green", files: s.files, gaps };
}

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const gapName = (g) => g.file ?? `part ${g.part} left no result`;

export function describe(result, label) {
  if (result.kind === "running") return `${label}: running`;
  if (result.kind === "none")
    return `${label}: no tests affected by this change`;
  if (result.kind === "empty") return `${label}: no tests ran`;
  if (result.kind === "green")
    return `${label}: green (${plural(result.files, "file")})`;
  let d = `${label}: ${plural(result.gaps.length, "gap")}: `;
  const names = result.gaps.map(gapName);
  for (let i = 0; i < names.length; i++) {
    const sep = i ? ", " : "";
    const more = names.length - i;
    const tail = more > 1 ? `, +${more - 1}` : "";
    if ((d + sep + names[i] + tail).length > LIMIT) {
      const rest = `${sep}+${more}`;
      d = (d + rest).length <= LIMIT ? d + rest : d.replace(/, $/, "");
      break;
    }
    d += sep + names[i];
  }
  return d.slice(0, LIMIT);
}

export function summaryMarkdown(result, label) {
  const lines = [`### ${describe({ ...result, gaps: [] }, label)}`, ""];
  if (result.kind === "gaps")
    lines[0] = `### ${label}: ${plural(result.gaps.length, "gap")} (${plural(result.files, "file")} ran)`;
  for (const g of result.gaps) {
    lines.push(g.file ? `- \`${g.file}\`` : `- ${gapName(g)}`);
    for (const t of g.tests ?? []) lines.push(`  - ${t}`);
  }
  return lines.join("\n") + "\n";
}

function readParts(dir, expected) {
  const parts = [];
  for (let i = 1; i <= expected; i++) {
    const f = path.join(dir, `part-${i}.json`);
    parts.push({ part: String(i), json: readJson(f) });
  }
  return parts;
}

function readJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, "utf-8"));
  } catch {
    return null;
  }
}

export function mergePart(rest, docker) {
  if (!Array.isArray(rest?.testResults)) return null;
  if (!Array.isArray(docker?.testResults)) return null;
  return { testResults: [...rest.testResults, ...docker.testResults] };
}

async function post(status, context) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN, SHA, RUN_URL } =
    process.env;
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !SHA)
    throw new Error("posting needs GITHUB_TOKEN, GITHUB_REPOSITORY and SHA");
  const r = await fetch(
    `${GITHUB_API_URL ?? "https://api.github.com"}/repos/${GITHUB_REPOSITORY}/statuses/${SHA}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${GITHUB_TOKEN}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        state: status.state,
        context,
        description: status.description,
        ...(RUN_URL ? { target_url: RUN_URL } : {}),
      }),
    },
  );
  if (!r.ok) throw new Error(`status post answered ${r.status}`);
}

export async function main(argv) {
  const opt = {};
  for (let i = 0; i < argv.length; i++)
    if (argv[i].startsWith("--")) opt[argv[i].slice(2)] = argv[++i];
  if (opt.merge === "yes") {
    if (!opt.rest || !opt.docker || !opt.out) {
      process.stderr.write(
        "usage: preview-report.mjs --merge yes --rest <file> --docker <file> --out <file>\n",
      );
      return 2;
    }
    const part = mergePart(readJson(opt.rest), readJson(opt.docker));
    if (!part) {
      process.stdout.write(
        "no result: the main or docker test run left none\n",
      );
      return 0;
    }
    fs.mkdirSync(path.dirname(opt.out), { recursive: true });
    fs.writeFileSync(opt.out, JSON.stringify(part));
    process.stdout.write(`${part.testResults.length} files in ${opt.out}\n`);
    return 0;
  }
  const expected = Number(opt.parts);
  if (!opt.dir || !opt.label || !opt.context || !(expected >= 0)) {
    process.stderr.write(
      "usage: preview-report.mjs --dir <dir> --parts <n> --label <text> --context <status context> [--summary <file>] [--none yes] [--pending yes] [--post yes]\n",
    );
    return 2;
  }
  let result;
  if (opt.pending === "yes")
    result = { state: "pending", kind: "running", files: 0, gaps: [] };
  else if (opt.none === "yes")
    result = { state: "success", kind: "none", files: 0, gaps: [] };
  else
    result = resultOf(
      summarize(readParts(opt.dir, expected), opt.root ?? process.cwd()),
    );
  const status = {
    state: result.state,
    description: describe(result, opt.label),
  };
  if (opt.summary && result.kind !== "running")
    fs.appendFileSync(opt.summary, summaryMarkdown(result, opt.label));
  process.stdout.write(
    `${JSON.stringify({ ...result, description: status.description })}\n`,
  );
  if (opt.post === "yes") await post(status, opt.context);
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (e) => {
      process.stderr.write(`${e.message}\n`);
      process.exitCode = 1;
    },
  );
}
