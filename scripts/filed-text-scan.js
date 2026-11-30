import { execFileSync } from "node:child_process";

import { orgHitsByLine, orgPatterns } from "../src/shared/org-names.js";

export const FINDING_LABEL = "filed-text-finding";
const WORKFLOW = "filed-text-scan.yml";

export function itemsOf(issues, comments) {
  return [
    ...issues.map((i) => ({
      url: i.html_url,
      kind: i.pull_request ? "pull request" : "issue",
      title: i.title ?? "",
      body: i.body ?? "",
      updatedAt: i.updated_at,
    })),
    ...comments.map((c) => ({
      url: c.html_url,
      kind: "comment",
      body: c.body ?? "",
      updatedAt: c.updated_at,
    })),
  ];
}

export function findingsFor(items, patterns, since, repo) {
  const from = Date.parse(since);
  const out = [];
  for (const item of items) {
    if (!(Date.parse(item.updatedAt) >= from)) continue;
    const texts = [
      ...(item.title !== undefined
        ? [{ field: "title", text: item.title }]
        : []),
      { field: item.kind === "comment" ? "comment" : "body", text: item.body },
    ];
    const hits = orgHitsByLine(texts, patterns, repo);
    if (hits.length) out.push({ url: item.url, kind: item.kind, hits });
  }
  return out;
}

export function findingText(f) {
  const where = f.hits
    .map((h) => `- ${h.field} line ${h.line}: listed pattern #${h.index}`)
    .join("\n");
  return {
    title: `Words check: a filed ${f.kind} needs an edit`,
    body: [
      `The scheduled words check found a listed name in this ${f.kind}:`,
      "",
      f.url,
      "",
      where,
      "",
      "Edit it to take the name out, then close this issue. The matched text is not shown here, and the item was not changed.",
      "",
      "(Den's filed-text scan, issue 1127.)",
    ].join("\n"),
  };
}

function realGh(args, { input, token } = {}) {
  return execFileSync("gh", args, {
    encoding: "utf-8",
    maxBuffer: 1 << 28,
    ...(input !== undefined ? { input } : {}),
    ...(token ? { env: { ...process.env, GH_TOKEN: token } } : {}),
  });
}

export function runScan({
  repo,
  findingsRepo,
  findingsToken,
  since,
  patterns,
  dryRun = false,
  gh = realGh,
  log = (l) => console.log(l),
}) {
  const list = (p, token) =>
    JSON.parse(gh(["api", "--paginate", "--slurp", p], { token })).flat();
  const q = `since=${encodeURIComponent(since)}&per_page=100`;
  const issues = list(`repos/${repo}/issues?state=all&${q}`);
  const comments = [
    ...list(`repos/${repo}/issues/comments?${q}`),
    ...list(`repos/${repo}/pulls/comments?${q}`),
  ];
  const findings = findingsFor(
    itemsOf(issues, comments),
    patterns,
    since,
    repo,
  );
  log(
    `filed-text scan: ${issues.length + comments.length} item(s) since ${since}, ${findings.length} with a listed name`,
  );
  if (!findingsToken) {
    log(
      `filed-text scan: findings App not set; ${findings.length} hit(s) not filed`,
    );
    return 1;
  }
  if (!findingsRepo || findingsRepo === repo) {
    log(
      `filed-text scan: no private findings repo (FILED_TEXT_FINDINGS_REPO); ${findings.length} hit(s) not filed`,
    );
    return 1;
  }
  if (!findings.length) return 0;
  if (dryRun) return 0;
  let visibility = "";
  try {
    visibility = String(
      gh(["api", `repos/${findingsRepo}`, "--jq", ".visibility"], {
        token: findingsToken,
      }),
    ).trim();
  } catch {
    visibility = "";
  }
  if (visibility !== "private") {
    log(
      `filed-text scan: the findings repo isn't private (${visibility || "its visibility can't be read"}); ${findings.length} finding(s) not filed`,
    );
    return 1;
  }
  const open = list(
    `repos/${findingsRepo}/issues?state=open&labels=${FINDING_LABEL}&per_page=100`,
    findingsToken,
  );
  let filed = 0;
  for (const f of findings) {
    if (open.some((o) => (o.body ?? "").includes(f.url))) continue;
    const t = findingText(f);
    gh(
      [
        "issue",
        "create",
        "-R",
        findingsRepo,
        "--title",
        t.title,
        "--label",
        FINDING_LABEL,
        "--body-file",
        "-",
      ],
      { input: t.body, token: findingsToken },
    );
    filed++;
  }
  log(`filed-text scan: ${filed} new finding(s) filed in the findings repo`);
  return 0;
}

function lastRunStart(repo) {
  try {
    const runs = JSON.parse(
      realGh([
        "api",
        `repos/${repo}/actions/workflows/${WORKFLOW}/runs?status=success&per_page=1`,
      ]),
    ).workflow_runs;
    return runs?.[0]?.run_started_at ?? null;
  } catch {
    return null;
  }
}

export function main(argv) {
  const arg = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const repo = arg("--repo");
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    console.error(
      "usage: filed-text-scan.mjs --repo owner/name [--since <ISO time>] [--dry-run]",
    );
    return 2;
  }
  const patterns = orgPatterns();
  if (!patterns.length) {
    console.error(
      "filed-text scan: no patterns (set DEN_ORG_NAMES or DEN_ORG_NAMES_FILE)",
    );
    return 2;
  }
  return runScan({
    repo,
    findingsRepo: (process.env.FILED_TEXT_FINDINGS_REPO ?? "").trim(),
    findingsToken: process.env.FILED_TEXT_FINDINGS_TOKEN ?? "",
    since:
      arg("--since") ??
      lastRunStart(repo) ??
      new Date(Date.now() - 25 * 3_600_000).toISOString(),
    patterns,
    dryRun: argv.includes("--dry-run"),
  });
}
