import * as path from "path";
import {
  issueWriteLimit,
  issueWriteSettings,
  SERVER_AGENT_ROLE,
} from "../github/issue-write.js";
import { projectGhSlugs } from "../projects/project-gh-slugs.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import { runGh } from "../reports/report-routes.js";
import { readFeedbackSettings } from "../reports/report-store.js";
import { readDenConfig, readUserConfig } from "../shared/den-config.js";
import { getDistRoot, getEngineRoot, getStateDir } from "../shared/paths.js";
import { product } from "../shared/product.js";
import type { CoachSettings } from "./settings.js";
import type { TriageBlock, TriageDeps, TriageIssue } from "./triage.js";

const LIST_LIMIT = 1000;
const OPEN_REPORTS =
  '"Reported from Den" in:body -label:triaged sort:created-asc';

async function openReports(repo: string): Promise<TriageIssue[] | null> {
  const r = await runGh([
    "issue",
    "list",
    "-R",
    repo,
    "--state",
    "open",
    "--search",
    OPEN_REPORTS,
    "--json",
    "number,title,body,labels",
    "--limit",
    String(LIST_LIMIT),
  ]);
  if (r.code !== 0) return null;
  try {
    const rows = JSON.parse(r.stdout) as (Omit<TriageIssue, "labels"> & {
      labels: { name: string }[];
    })[];
    return rows.map((i) => ({ ...i, labels: i.labels.map((l) => l.name) }));
  } catch {
    return null;
  }
}

const api = (...args: string[]) => runGh(["api", ...args]);

export async function repoBlocked(
  repo: string,
  publicWrites: boolean,
): Promise<TriageBlock | "github_failed" | null> {
  if (!publicWrites) {
    const seen = await api(`repos/${repo}`, "--jq", ".visibility");
    const is = seen.code === 0 ? seen.stdout.trim() : "";
    if (is === "public") return "public_off";
    if (is !== "private" && is !== "internal") return "github_failed";
  }
  const label = await api(`repos/${repo}/labels/triaged`);
  return label.code === 0 ? null : "no_label";
}

const writes = () => issueWriteSettings(readUserConfig, readDenConfig);

export function triageDeps(
  settings: () => CoachSettings,
  running: () => Promise<boolean>,
  tell: (text: string) => Promise<unknown>,
): TriageDeps {
  return {
    stateDir: getStateDir(),
    settings,
    now: Date.now,
    repos: () => {
      const fb = readFeedbackSettings(
        getEngineRoot(),
        path.join(getDistRoot(), product().configFile),
        readUserConfig().feedback,
      );
      return fb.enabled ? fb.repos : [];
    },
    projectFor: (repo) =>
      Object.keys(readWorkspacesFile().workspaces ?? {}).find((p) =>
        projectGhSlugs(p).some((s) => s.toLowerCase() === repo.toLowerCase()),
      ),
    roleAllowed: () => writes().roles.includes(SERVER_AGENT_ROLE),
    writesLeft: () => issueWriteLimit.left(writes().perHour),
    running,
    list: openReports,
    blocked: (repo) => repoBlocked(repo, writes().publicRepos),
    tell,
  };
}
