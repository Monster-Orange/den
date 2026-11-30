
import { execFile } from "child_process";
import { promisify } from "util";
import { GH_API_TIMEOUT_MS } from "../../shared/constants.js";
import {
  readDenConfig,
  readExplicitReleaseOrg,
  readReleaseConfig,
  releaseOwnerFor,
  type ReleaseConfig,
  type ReleaseRepo,
  type ResolvedReleaseTarget,
  resolveReleaseTarget,
} from "../../shared/den-config.js";
import { readCatalog } from "../../shared/environment-manager/catalog.js";
import { orgOf } from "../../shared/manifest/service-links.js";
import {
  ghOwnerOf,
  isSourcedOrg,
  orgHasGithub,
} from "../../shared/org-sources.js";
import { listReposWithManifests } from "../../shared/manifest/workspace-manifests.js";

import { product } from "../../shared/product.js";
const execFileAsync = promisify(execFile);

const GH_MAX_BUFFER = 16 * 1024 * 1024;
const VERIFY_CACHE_TTL_MS = 45_000;
const RUNS_CACHE_TTL_MS = 10_000;
const DISPATCH_SETTLE_MS = 5_000;


export type ReleaseStatusKind =
  | "up-to-date"
  | "behind"
  | "off-main"
  | "ahead"
  | "no-deploy"
  | "conflict"
  | "error";

export interface StatusWords {
  key: string;
  vars?: Record<string, string | number>;
}
const said = (key: string, vars?: StatusWords["vars"]): StatusWords =>
  vars ? { key, vars } : { key };

export interface ReleaseStatus {
  kind: ReleaseStatusKind;
  text: string;
  t?: StatusWords;
  aheadBy?: number;
  behindBy?: number;
  warn?: string;
  warnT?: StatusWords;
}

export interface ReleaseRow {
  repo: string;
  gh: string;
  wave: number;
  workflow: string;
  environment: string;
  sourceBranch: string;
  mainSha: string | null;
  mainShort: string | null;
  deployedSha: string | null;
  deployedShort: string | null;
  branch: string | null;
  deployedAt: string | null;
  runId: string | null;
  runUrl: string | null;
  source?: string;
  deployer: string | null;
  status: ReleaseStatus;
}

export interface CdRun {
  id: string;
  url: string;
  status: string;
  conclusion: string | null;
  title: string;
  event: string;
  createdAt: string;
  envHint: string | null;
}

export interface RepoRunState {
  repo: string;
  running: CdRun | null;
  last: CdRun | null;
}

export interface DeployPlanEntry {
  repo: string;
  workflow: string;
  ref: string;
  wave: number;
  inputs?: Record<string, string>;
}

export type ReleaseEvent =
  | { type: "log"; text: string; level?: "info" | "warn" | "error" }
  | { type: "phase"; name: string }
  | {
      type: "run";
      repo: string;
      runId: string | null;
      url: string | null;
      status: string;
      conclusion: string | null;
    }
  | { type: "done"; ok: boolean; summary: string };

type Emit = (ev: ReleaseEvent) => void;


async function gh(
  args: string[],
  timeout = GH_API_TIMEOUT_MS,
): Promise<string> {
  const { stdout } = await execFileAsync("gh", args, {
    encoding: "utf-8",
    timeout,
    maxBuffer: GH_MAX_BUFFER,
  });
  return stdout.trim();
}

async function ghSafe(
  args: string[],
  timeout = GH_API_TIMEOUT_MS,
): Promise<string> {
  try {
    return await gh(args, timeout);
  } catch {
    return "";
  }
}

export function envFromTitle(
  title: string | null | undefined,
  environments: string[],
): string | null {
  const m = /→\s*([A-Za-z0-9_-]+)\s*$/.exec(title ?? "");
  if (!m) return null;
  const candidate = m[1].toLowerCase();
  return environments.some((e) => e.toLowerCase() === candidate)
    ? candidate
    : null;
}

const short = (sha: string | null): string | null =>
  sha ? sha.slice(0, 7) : null;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function abortableDelay(
  ms: number,
  aborted: () => boolean,
): Promise<void> {
  const step = 500;
  let waited = 0;
  while (waited < ms && !aborted()) {
    await delay(Math.min(step, ms - waited));
    waited += step;
  }
}

export const DEPLOYS_OFF_MESSAGE = `Deploys are off: the Release page is read-only. Set release.deploy: true in ${product().configFile} to enable them.`;

export class ReleaseService {
  private verifyCache = new Map<
    string,
    { rows: ReleaseRow[]; fetchedAt: number }
  >();

  private runsCache: { rows: RepoRunState[]; fetchedAt: number } | null = null;
  private runsInFlight: Promise<RepoRunState[]> | null = null;

  config(): ReleaseConfig {
    const cfg = readReleaseConfig();
    const known = new Set(cfg.repos.map((r) => r.name));
    return {
      ...cfg,
      repos: releasableOnGithub([
        ...cfg.repos,
        ...manifestReleaseRepos().filter((r) => !known.has(r.name)),
      ]),
    };
  }

  private ownerFor(repo: string, cfg: ReleaseConfig): string {
    return releaseOwnerFor({
      explicitOrg: readExplicitReleaseOrg(),
      catalogOwner: ghOwnerOf(readCatalog()[repo]),
      githubOrg: cfg.org,
    });
  }

  slug(repo: string, cfg = this.config()): string {
    const gh = cfg.repos.find((r) => r.name === repo)?.gh;
    return gh && gh.includes("/") ? gh : `${this.ownerFor(repo, cfg)}/${repo}`;
  }

  async listRepoRuns(forceRefresh = false): Promise<RepoRunState[]> {
    const fresh =
      this.runsCache &&
      Date.now() - this.runsCache.fetchedAt < RUNS_CACHE_TTL_MS;
    if (!forceRefresh && fresh) return this.runsCache!.rows;
    if (this.runsInFlight) return this.runsInFlight;

    const cfg = this.config();
    const repos = (cfg.repos ?? []).filter(
      (r) => r.enabled !== false && r.workflow,
    );

    this.runsInFlight = Promise.all(
      repos.map(async (repo): Promise<RepoRunState> => {
        const slug = this.slug(repo.name, cfg);
        const workflows = [
          ...new Set(
            cfg.environments.flatMap(
              (e) => resolveReleaseTarget(repo, e, cfg).workflows,
            ),
          ),
        ];
        const runs: CdRun[] = [];
        for (const raw of await Promise.all(
          workflows.map((wf) =>
            ghSafe([
              "api",
              "-X",
              "GET",
              `repos/${slug}/actions/workflows/${encodeURIComponent(wf)}/runs?per_page=10`,
              "--jq",
              "[.workflow_runs[] | {id:(.id|tostring), url:.html_url, status:.status, conclusion:.conclusion, title:.display_title, event:.event, createdAt:.created_at}]",
            ]),
          ),
        )) {
          try {
            const parsed: unknown = JSON.parse(raw || "[]");
            if (Array.isArray(parsed))
              for (const r of parsed as CdRun[])
                runs.push({
                  ...r,
                  envHint: envFromTitle(r.title, cfg.environments),
                });
          } catch {
            /* empty */
          }
        }
        runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return {
          repo: repo.name,
          running: runs.find((r) => r.status !== "completed") ?? null,
          last: runs.find((r) => r.status === "completed") ?? null,
        };
      }),
    )
      .then((rows) => {
        this.runsCache = { rows, fetchedAt: Date.now() };
        return rows;
      })
      .finally(() => {
        this.runsInFlight = null;
      });

    return this.runsInFlight;
  }

  async verifyEnv(env: string, forceRefresh = false): Promise<ReleaseRow[]> {
    const cached = this.verifyCache.get(env);
    if (
      !forceRefresh &&
      cached &&
      Date.now() - cached.fetchedAt < VERIFY_CACHE_TTL_MS
    ) {
      return cached.rows;
    }
    const cfg = this.config();
    const rows = await Promise.all(
      cfg.repos.flatMap((repo) => {
        const target = resolveReleaseTarget(repo, env, cfg);
        return target.environments.map((ghEnv) =>
          this.verifyOne(env, repo, cfg, ghEnv, target),
        );
      }),
    );
    this.verifyCache.set(env, { rows, fetchedAt: Date.now() });
    return rows;
  }

  invalidate(env?: string): void {
    if (env) this.verifyCache.delete(env);
    else this.verifyCache.clear();
  }

  private async verifyOne(
    env: string,
    repo: ReleaseRepo,
    cfg: ReleaseConfig,
    ghEnv: string,
    target: ResolvedReleaseTarget,
  ): Promise<ReleaseRow> {
    const ghSlug = this.slug(repo.name, cfg);
    const src = target.branch;
    const base = {
      repo: repo.name,
      gh: ghSlug,
      wave: repo.wave,
      workflow: target.workflows[0],
      environment: ghEnv,
      sourceBranch: src,
    };
    const errorRow = (
      status: ReleaseStatus,
      mainSha: string | null = null,
      deployedSha: string | null = null,
      branch: string | null = null,
      deployedAt: string | null = null,
      runId: string | null = null,
      deployer: string | null = null,
    ): ReleaseRow => ({
      ...base,
      mainSha,
      mainShort: short(mainSha),
      deployedSha,
      deployedShort: short(deployedSha),
      branch,
      deployedAt,
      runId,
      runUrl: runId
        ? `https://github.com/${ghSlug}/actions/runs/${runId}`
        : null,
      deployer,
      status,
    });

    const mainSha = await ghSafe([
      "api",
      "-X",
      "GET",
      `repos/${ghSlug}/branches/${encodeURIComponent(src)}`,
      "--jq",
      ".commit.sha",
    ]);
    if (!mainSha || mainSha === "null") {
      return errorRow({
        kind: "error",
        text: `could not read ${src} branch`,
        t: said("rel.st.noBranch", { branch: src }),
      });
    }

    const source = repo.sources?.[env];
    if (repo.sources && !source) {
      return errorRow(
        {
          kind: "no-deploy",
          text: `? no release source for ${env} in ${product().manifestYml}`,
          t: said("rel.st.noSource", { env, file: product().manifestYml }),
        },
        mainSha,
      );
    }
    if (source?.version) {
      const sha = await readVersionSha(source.version, source.field ?? "build");
      if (sha.ok) {
        return {
          ...errorRow({ kind: "up-to-date", text: "" }, mainSha, sha.sha),
          source: "version endpoint",
          status: await classifyAgainstMain(
            ghSlug,
            mainSha,
            sha.sha,
            undefined,
            src,
          ),
        };
      }
      if (!source.deployment && !repo.workflow) {
        return {
          ...errorRow(
            {
              kind: "error",
              text: `✗ version endpoint: ${sha.error}`,
              t: said("rel.st.versionErr", { error: sha.error }),
            },
            mainSha,
          ),
          source: "version endpoint",
        };
      }
    }
    if (source && !source.deployment) {
      const run = await ghSafe([
        "api",
        "-X",
        "GET",
        `repos/${ghSlug}/actions/workflows/${encodeURIComponent(repo.workflow)}/runs?branch=${encodeURIComponent(src)}&status=success&per_page=1`,
        "--jq",
        '.workflow_runs[0] | [(.head_sha // ""), (.created_at // ""), ((.id // "")|tostring), (.triggering_actor.login // .actor.login // "")] | @tsv',
      ]);
      const [sha = "", at = "", rid = "", actor = ""] = run.split("\t");
      if (!repo.workflow || !sha) {
        return {
          ...errorRow(
            {
              kind: "no-deploy",
              text: `? no successful deploy run on ${src}`,
              t: said("rel.st.noRun", { branch: src }),
            },
            mainSha,
          ),
          source: "workflow run",
        };
      }
      return {
        ...errorRow(
          { kind: "up-to-date", text: "" },
          mainSha,
          sha,
          src,
          at || null,
          rid || null,
          actor || null,
        ),
        source: "workflow run",
        status: await classifyAgainstMain(ghSlug, mainSha, sha, undefined, src),
      };
    }
    const deployEnv = source?.deployment ?? ghEnv;

    const deploymentsRaw = await ghSafe([
      "api",
      "-X",
      "GET",
      `repos/${ghSlug}/deployments?environment=${encodeURIComponent(deployEnv)}&per_page=50`,
    ]);
    if (!deploymentsRaw) {
      return errorRow(
        {
          kind: "conflict",
          text: "✗ deployments API error",
          t: said("rel.st.deploymentsErr"),
        },
        mainSha,
      );
    }
    let deployments: Array<{
      id: number;
      sha: string;
      created_at: string;
      ref: string;
      creator?: { login?: string };
    }> = [];
    try {
      deployments = JSON.parse(deploymentsRaw);
    } catch {
      deployments = [];
    }

    let deployedSha = "";
    let deployedAt = "";
    let deployedRef = "";
    let deployedCreator = "";
    let runId: string | null = null;
    let runConcl = "";
    let runActor = "";
    let newestState = "";
    let newestAt = "";
    let firstCd = true;
    for (const d of deployments) {
      if (!d?.id) continue;
      const srow = await ghSafe([
        "api",
        "-X",
        "GET",
        `repos/${ghSlug}/deployments/${d.id}/statuses?per_page=1`,
        "--jq",
        '[(.[0].state // ""), (.[0].log_url // .[0].target_url // "")] | @tsv',
      ]);
      const [state = "", logurl = ""] = srow.split("\t");

      const rm = logurl.match(/runs\/(\d+)/);
      if (!rm) continue;
      const rid = rm[1];
      const runRow = await ghSafe([
        "api",
        "-X",
        "GET",
        `repos/${ghSlug}/actions/runs/${rid}`,
        "--jq",
        '[(.conclusion // .status // ""), (.triggering_actor.login // .actor.login // ""), (.path // "")] | @tsv',
      ]);
      const [rConcl = "", rActor = "", rPath = ""] = runRow.split("\t");
      const rWorkflow = rPath.split("/").pop() || "";
      const wanted = target.workflows.filter(Boolean);
      if (wanted.length && !wanted.includes(rWorkflow)) continue;

      if (firstCd) {
        newestState = state;
        newestAt = d.created_at;
        firstCd = false;
      }
      if (state === "success" || state === "inactive") {
        deployedSha = d.sha;
        deployedAt = d.created_at;
        deployedRef = d.ref;
        deployedCreator = d.creator?.login ?? "";
        runId = rid;
        runConcl = rConcl;
        runActor = rActor;
        base.workflow = rWorkflow;
        break;
      }
    }

    if (!deployedSha) {
      let note = `no successful ${repo.workflow || "CD"} deployment to ${deployEnv}`;
      let t = said("rel.st.noDeploy", {
        workflow: repo.workflow || "CD",
        env: deployEnv,
      });
      if (newestState && newestState !== "success") {
        note = `last CD deploy ${newestState} (none succeeded)`;
        t = said("rel.st.lastFailed", { state: newestState });
      }
      return errorRow({ kind: "no-deploy", text: `? ${note}`, t }, mainSha);
    }

    if (runConcl && runConcl !== "success") {
      return errorRow(
        {
          kind: "conflict",
          text: `✗ deploy run ${runConcl} — NOT rolled out`,
          t: said("rel.st.runConcl", { state: runConcl }),
        },
        mainSha,
        deployedSha,
        deployedRef,
        deployedAt,
        runId,
        runActor || deployedCreator || null,
      );
    }

    let warn: string | undefined;
    let warnT: StatusWords | undefined;
    if (newestState && newestState !== "success" && newestAt > deployedAt) {
      warn = `⚠ newer deploy ${newestState} @ ${newestAt.slice(0, 19)}Z`;
      warnT = said("rel.st.newer", { state: newestState, at: newestAt });
    }

    const status = await classifyAgainstMain(
      ghSlug,
      mainSha,
      deployedSha,
      warn,
      src,
    );
    if (warnT) status.warnT = warnT;

    return {
      ...base,
      mainSha,
      mainShort: short(mainSha),
      deployedSha,
      deployedShort: short(deployedSha),
      branch: deployedRef || null,
      deployedAt: deployedAt || null,
      runId,
      runUrl: runId
        ? `https://github.com/${ghSlug}/actions/runs/${runId}`
        : null,
      deployer: runActor || deployedCreator || null,
      source: "GitHub deployment",
      status,
    };
  }


  async listBranches(repo: string): Promise<string[]> {
    const ghSlug = this.slug(repo);
    const raw = await ghSafe([
      "api",
      "--paginate",
      `repos/${ghSlug}/branches?per_page=100`,
      "--jq",
      "[.[].name]",
    ]);
    if (!raw) return [];
    const names = raw
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return JSON.parse(line) as string[];
        } catch {
          return [];
        }
      });
    const rest = names.filter((n) => n !== "main").sort();
    return names.includes("main") ? ["main", ...rest] : rest;
  }

  private async dispatchOne(
    env: string,
    entry: DeployPlanEntry,
    cfg: ReleaseConfig,
    emit: Emit,
  ): Promise<string | null> {
    const ghSlug = this.slug(entry.repo, cfg);
    const startIso = new Date().toISOString();
    emit({
      type: "log",
      text: `[dispatch] ${entry.repo} @ ${entry.ref} → ${env}`,
    });
    emit({
      type: "run",
      repo: entry.repo,
      runId: null,
      url: null,
      status: "dispatching",
      conclusion: null,
    });

    try {
      await gh([
        "workflow",
        "run",
        entry.workflow,
        "--repo",
        ghSlug,
        "--ref",
        entry.ref,
        ...Object.entries(entry.inputs ?? { environment: env }).flatMap(
          ([k, v]) => ["-f", `${k}=${v}`],
        ),
      ]);
    } catch (e) {
      emit({
        type: "log",
        level: "error",
        text: `  [error] failed to dispatch ${entry.repo}: ${(e as Error).message}`,
      });
      emit({
        type: "run",
        repo: entry.repo,
        runId: null,
        url: null,
        status: "completed",
        conclusion: "dispatch-failed",
      });
      throw e;
    }

    await delay(DISPATCH_SETTLE_MS);

    const runId = await ghSafe([
      "run",
      "list",
      "--repo",
      ghSlug,
      "--workflow",
      entry.workflow,
      "--limit",
      "10",
      "--json",
      "databaseId,createdAt,event",
      "--jq",
      `[.[] | select(.event=="workflow_dispatch" and .createdAt >= "${startIso}")][0].databaseId`,
    ]);

    if (!runId || runId === "null") {
      emit({
        type: "log",
        level: "warn",
        text: `  [warn] could not resolve run id for ${entry.repo}; monitoring skipped.`,
      });
      emit({
        type: "run",
        repo: entry.repo,
        runId: null,
        url: null,
        status: "skipped",
        conclusion: null,
      });
      return null;
    }

    const url = `https://github.com/${ghSlug}/actions/runs/${runId}`;
    emit({ type: "log", text: `  → run ${runId} (${url})` });
    emit({
      type: "run",
      repo: entry.repo,
      runId,
      url,
      status: "queued",
      conclusion: null,
    });
    return runId;
  }

  private async runStatus(
    repo: string,
    runId: string,
    cfg: ReleaseConfig,
  ): Promise<{ status: string; conclusion: string | null; url: string }> {
    const ghSlug = this.slug(repo, cfg);
    const row = await ghSafe([
      "run",
      "view",
      runId,
      "--repo",
      ghSlug,
      "--json",
      "status,conclusion,url",
      "--jq",
      '[.status, (.conclusion // ""), .url] | @tsv',
    ]);
    const [status = "unknown", conclusion = "", url = ""] = row.split("\t");
    return { status, conclusion: conclusion || null, url };
  }

  private async monitor(
    runIds: Map<string, string | null>,
    cfg: ReleaseConfig,
    emit: Emit,
    aborted: () => boolean,
  ): Promise<string[]> {
    const failed: string[] = [];
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (aborted()) return failed;
      let allTerminal = true;
      failed.length = 0;

      for (const [repo, runId] of runIds) {
        if (!runId) {
          emit({
            type: "run",
            repo,
            runId: null,
            url: null,
            status: "skipped",
            conclusion: "unresolved-run-id",
          });
          failed.push(repo);
          continue;
        }
        const { status, conclusion, url } = await this.runStatus(
          repo,
          runId,
          cfg,
        );
        emit({
          type: "run",
          repo,
          runId,
          url,
          status,
          conclusion,
        });
        if (status !== "completed") {
          allTerminal = false;
        } else if (conclusion && conclusion !== "success") {
          failed.push(repo);
        }
      }

      if (allTerminal) return failed;
      await abortableDelay(cfg.pollSeconds * 1000, aborted);
    }
  }

  async deploy(
    env: string,
    plan: DeployPlanEntry[],
    emit: Emit,
    aborted: () => boolean,
  ): Promise<boolean> {
    const cfg = this.config();
    if (!cfg.deploy) {
      emit({
        type: "done",
        ok: false,
        summary: DEPLOYS_OFF_MESSAGE,
      });
      return false;
    }
    this.invalidate(env);

    const waves = [...new Set(plan.map((p) => p.wave))].sort((a, b) => a - b);
    const allRunIds = new Map<string, string | null>();
    let lastFailed: string[] = [];

    for (let wi = 0; wi < waves.length; wi++) {
      if (aborted()) {
        emit({ type: "done", ok: false, summary: "Aborted." });
        return false;
      }
      const wave = waves[wi];
      const entries = plan.filter((p) => p.wave === wave);
      emit({
        type: "phase",
        name: `Wave ${wave} — dispatch (${entries.map((e) => e.repo).join(", ")})`,
      });

      const waveRunIds = new Map<string, string | null>();
      for (let i = 0; i < entries.length; i++) {
        if (aborted()) {
          emit({ type: "done", ok: false, summary: "Aborted." });
          return false;
        }
        let runId: string | null = null;
        try {
          runId = await this.dispatchOne(env, entries[i], cfg, emit);
        } catch {
          emit({
            type: "done",
            ok: false,
            summary: `Dispatch failed for ${entries[i].repo}; aborting.`,
          });
          return false;
        }
        waveRunIds.set(entries[i].repo, runId);
        allRunIds.set(entries[i].repo, runId);
        if (i < entries.length - 1) {
          emit({
            type: "log",
            text: `  (waiting ${cfg.staggerSeconds}s before next dispatch)`,
          });
          await abortableDelay(cfg.staggerSeconds * 1000, aborted);
        }
      }

      const isLast = wi === waves.length - 1;
      emit({
        type: "phase",
        name: isLast
          ? `Wave ${wave} — monitor`
          : `Wave ${wave} — gate (waiting for success before next wave)`,
      });
      const failed = await this.monitor(waveRunIds, cfg, emit, aborted);
      if (aborted()) {
        emit({ type: "done", ok: false, summary: "Aborted." });
        return false;
      }
      lastFailed = failed;
      if (failed.length > 0 && !isLast) {
        emit({
          type: "log",
          level: "error",
          text: `[gate] wave ${wave} failed: ${failed.join(", ")}. Aborting subsequent waves.`,
        });
        emit({
          type: "done",
          ok: false,
          summary: `Wave ${wave} failed (${failed.join(", ")}); later waves cancelled.`,
        });
        return false;
      }
    }

    const ok = lastFailed.length === 0;
    emit({
      type: "done",
      ok,
      summary: ok
        ? `All ${allRunIds.size} deployment(s) succeeded.`
        : `${lastFailed.length} deployment(s) did not succeed: ${lastFailed.join(", ")}.`,
    });
    return ok;
  }
}

export const releaseService = new ReleaseService();

export async function classifyAgainstMain(
  ghSlug: string,
  mainSha: string,
  deployedSha: string,
  warn?: string,
  src = "main",
): Promise<ReleaseStatus> {
  let status: ReleaseStatus;
  if (deployedSha === mainSha) {
    status = {
      kind: "up-to-date",
      text: "✓ up-to-date",
      t: said("rel.st.upToDate"),
      warn,
    };
  } else {
    const cmpRaw = await ghSafe([
      "api",
      "-X",
      "GET",
      `repos/${ghSlug}/compare/${deployedSha}...${encodeURIComponent(src)}`,
    ]);
    if (!cmpRaw) {
      status = {
        kind: "conflict",
        text: "✗ drift (compare API error)",
        t: said("rel.st.compareErr"),
        warn,
      };
    } else {
      let cmp: { status?: string; ahead_by?: number; behind_by?: number } = {};
      try {
        cmp = JSON.parse(cmpRaw);
      } catch {
        /* empty */
      }
      const aheadBy = cmp.ahead_by ?? 0;
      const behindBy = cmp.behind_by ?? 0;
      switch (cmp.status) {
        case "ahead":
          status = {
            kind: "behind",
            text: `✗ behind ${src} by ${aheadBy} commit(s)`,
            t: said("rel.st.behind", { branch: src, n: aheadBy }),
            aheadBy,
            warn,
          };
          break;
        case "diverged":
          status = {
            kind: "off-main",
            text: `⚠ off-${src} (${src} +${aheadBy}/-${behindBy})`,
            t: said("rel.st.off", {
              branch: src,
              ahead: aheadBy,
              behind: behindBy,
            }),
            aheadBy,
            behindBy,
            warn,
          };
          break;
        case "behind":
          status = {
            kind: "ahead",
            text: `⚠ ahead of ${src} by ${behindBy} commit(s)`,
            t: said("rel.st.ahead", { branch: src, n: behindBy }),
            behindBy,
            warn,
          };
          break;
        default:
          status = {
            kind: "conflict",
            text: `✗ drift (status=${cmp.status ?? "?"})`,
            t: said("rel.st.drift", { status: cmp.status ?? "?" }),
            warn,
          };
      }
    }
  }
  return status;
}

export async function readVersionSha(
  url: string,
  field: string,
  timeoutMs = 10_000,
): Promise<{ ok: true; sha: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
      redirect: "manual",
    });
    if (res.status !== 200) return { ok: false, error: `HTTP ${res.status}` };
    let v: unknown = await res.json();
    for (const k of field.split(".")) {
      v =
        v && typeof v === "object"
          ? (v as Record<string, unknown>)[k]
          : undefined;
    }
    if (typeof v !== "string" || !/^[0-9a-f]{7,40}$/i.test(v))
      return { ok: false, error: `no commit SHA at "${field}"` };
    return { ok: true, sha: v.toLowerCase() };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function releasableOnGithub(repos: ReleaseRepo[]): ReleaseRepo[] {
  const orgs = readDenConfig().orgs ?? {};
  if (!Object.values(orgs).some(isSourcedOrg)) return repos;
  const catalog = readCatalog();
  return repos.filter((r) => {
    const org = orgOf(r.name, catalog, orgs);
    return !org || orgHasGithub(org, orgs);
  });
}

export function manifestReleaseRepos(): ReleaseRepo[] {
  const catalog = readCatalog();
  return listReposWithManifests(null, catalog)
    .filter((r) => r.manifest.release)
    .map((r) => ({
      name: r.repo,
      gh: catalog[r.repo]?.gh,
      workflow: r.manifest.release?.workflow ?? "",
      wave: 0,
      sources: (r.manifest.release?.environments ??
        {}) as ReleaseRepo["sources"],
    }));
}
