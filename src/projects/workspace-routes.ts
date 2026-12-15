import {
  UNPUSHED_CODE,
  UNPUSHED_ERROR,
  UnpushedWorkError,
  unpushedUnder,
  unpushedWork,
  type RepoWork,
} from "./unpushed-work.js";
import {
  answerLegacyDefault,
  legacyDefaultFields,
  migrateLegacyDefault,
  type LegacyDefaultAnswer,
} from "./legacy-default.js";
import { listRecords } from "../shared/agents/records.js";
import { projectSettingFields } from "../shared/setting-changes.js";
import {
  removeServiceRoute,
  restoreServiceRoute,
} from "./removed-services-routes.js";
import { repoHasRuntime } from "./repo-kind.js";
import { reservedWorkspaceError } from "../shared/agents/server-agent.js";
import { loadApplicationTree } from "./environment-manager/load-applications.js";
import { localCommandsFor } from "./stacks/manifest-commands.js";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { execFile, execSync } from "child_process";
import { singleFlight } from "../shared/http/single-flight.js";
import {
  AgentError,
  disposeWorkspaceAgents,
  workspaceAgents,
  type AgentsResolved,
} from "../agents/agent-ops.js";
import { webDeps } from "../agents/agent-routes.js";
import {
  readBody,
  readMethodOnly,
  sendJson,
  send400,
} from "../ui/server/http-helpers.js";
import type { ResolvedService } from "../shared/types/index.js";
import { projectCapValueError } from "../shared/agents/project-cap.js";
import type { EditorManager } from "./editor-manager.js";
import type { GitHubService } from "../github/github-service.js";
import { JETBRAINS_EDITORS } from "./editor-manager.js";
import { stackNamespaceRows } from "./stacks/namespace.js";
import {
  readWorkspacesFile,
  writeWorkspacesFile,
  setActiveWorkspace,
  activateWorkspace,
  deactivateWorkspace,
  createWorkspace,
  setFocusedWorkspace,
  getActiveWorkspace,
  getWorkspaceByName,
  isWorkspaceActive,
  deleteWorkspaceConfig,
  renameWorkspace,
  resolveWorkspaceInput,
  listWorkspaceServices,
  resolveServiceSource,
  parseAddress,
  noAutostartRepos,
  computeMissingDeps,
  generateVSCodeWorkspace,
  syncJetBrainsWorkspaceSymlinks,
  DEN_SERVICES_DIR,
  DEN_WORKSPACES_DIR,
  resolveWorkspaceDir,
} from "./environment-manager/workspaces.js";
import {
  checkServiceHealth,
  claimHealthyService,
  settledDaemonRecord,
  runServiceCommand,
  prepareServiceSecretEnv,
  resolveService,
  hasRunningOpctlContainers,
  releaseWorkspaceDaemons,
} from "./environment-manager/service-runner.js";
import {
  ensureManagedServiceClone,
  ensureManagedServiceCloneNewBranch,
  ensureDevManagedClone,
  deleteWorkspaceDirectory,
  workspaceDirectoryPath,
  checkManagedCloneBehind,
  pullManagedClone,
  runSetupHidden,
} from "./environment-manager/workspace-manager.js";
import {
  expandSameRepoWaitDeps,
  getWaitDeps,
} from "./environment-manager/dag.js";
import { deriveGraph } from "./environment-manager/derivation/derive-graph.js";
import { githubOrgFor } from "./environment-manager/workspace-org.js";
import {
  deriveStartTargets,
  filterClosureForStart,
  orderForUp,
} from "./environment-manager/derivation/derived-up.js";
import { readManifest } from "./manifest/read-manifest.js";
import { placementRefusal, servicePlacement } from "./manifest/placement.js";
import {
  checkRepoSecrets,
  describeSecretsCheck,
  seedSecretsFromSibling,
} from "./environment-manager/secrets-check.js";
import { serviceEnvProviderRepos } from "./environment-manager/service-env.js";
import { depService } from "./manifest/deps.js";
import { waitForReady } from "./environment-manager/readiness.js";
import {
  readCatalog,
  needsGhRepair,
  resolveRepoCloneSource,
  upsertCatalogEntry,
} from "./environment-manager/catalog.js";
import { getReposRoot, readUserConfig } from "../shared/den-config.js";
import { workspaceNameRefusal, workspaceSlug } from "./workspace-name.js";
import { redactRemote } from "./environment-manager/git-remote.js";
import { getDistRoot, getStateDir } from "../shared/paths.js";
import {
  isMultiBlueprint,
  seedBlueprintWorkspaces,
  seedDefaultWorkspace,
  blueprintKey,
} from "./environment-manager/default-workspace.js";
import { getSudoEnv, prewarmSudo, watchSudo } from "../secrets/sudo-store.js";
import {
  devManagedPaths,
  selectSyncTargets,
} from "./environment-manager/sync-targets.js";
import { recordAction } from "../logs-audit/audit.js";
import {
  fixtureProjectRefusal,
  fixtureTestInstall,
  type FixtureProjectAsk,
  type FixtureProjectOp,
} from "../test-installs/fixture-projects.js";
import { FIXTURE_PRINCIPAL } from "../test-installs/fixture-person.js";
import {
  agentFocusRefusal,
  agentFocusedReadRefusal,
  agentPrincipalOf,
  agentRowFilter,
  auditActorOf,
  fixturePersonOf,
  principalOf,
} from "../sign-in/request-guard.js";
import { narrowByWorkspace } from "../shared/agents/scope-rule.js";
import { approvalsView, patchApprovals } from "../approvals/approval-policy.js";

function projectApprovals(raw: unknown): {
  approvals_policy: string | null;
  approvals_watch: string[];
  approvals_critical: string[];
} {
  const v = approvalsView(raw);
  return {
    approvals_policy: v.policy,
    approvals_watch: v.watch,
    approvals_critical: v.critical,
  };
}
import {
  GIT_REMOTE_TIMEOUT_MS,
  DETACH_WINDOW_MS,
} from "../shared/constants.js";

import { product } from "../shared/product.js";
import { patchProjectHubLoop, projectHubLoop } from "../hub-link/hub-loop.js";
import { isRepoName } from "./repo-name.js";

const hubLoopFields = (ws: unknown) => {
  const l = projectHubLoop(ws);
  return { hub_delivery_loop: l.on, hub_delivery_loop_extra: l.extra };
};

const ROOT = getDistRoot();

function gitOut(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      { cwd, encoding: "utf-8", timeout: GIT_REMOTE_TIMEOUT_MS },
      (err, stdout) => resolve(err ? null : stdout.trim()),
    );
  });
}

async function buildAvailableRepos(wsOverride: string | null) {
  const reposRoot = getReposRoot();
  const wsFile = wsOverride ? readWorkspacesFile() : null;
  const ws =
    wsOverride && wsFile?.workspaces[wsOverride]
      ? { config: wsFile.workspaces[wsOverride] }
      : getActiveWorkspace();
  const catalog = readCatalog();
  const existingAddresses = new Set(Object.keys(ws?.config.services ?? {}));

  const existingGhSlugs = new Set<string>();
  for (const addr of existingAddresses) {
    const { repoName } = parseAddress(addr, catalog);
    const gh = catalog[repoName]?.gh;
    if (gh) existingGhSlugs.add(gh.toLowerCase());
  }

  const getRemoteGh = async (absPath: string): Promise<string | null> => {
    const remote = await gitOut(absPath, ["remote", "get-url", "origin"]);
    const m =
      remote?.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/) ?? null;
    return m ? m[1].toLowerCase() : null;
  };
  const pending: Promise<void>[] = [];
  const isAdded = (relPath: string, gh: string | null): boolean =>
    existingAddresses.has(relPath) ||
    (!!gh && existingGhSlugs.has(gh.toLowerCase()));

  type RepoEntry = {
    name: string;
    relPath: string;
    absPath: string | null;
    hasManifest: boolean;
    alreadyAdded: boolean;
    source: "local" | "catalog" | "managed";
    gh: string | null;
    currentBranch?: string | null;
  };
  const entries: RepoEntry[] = [];
  const seenRelPaths = new Set<string>();

  const exists = (p: string): Promise<boolean> =>
    fs.promises.access(p).then(
      () => true,
      () => false,
    );
  const walkDir = async (
    dir: string,
    relPrefix: string,
    depth: number,
  ): Promise<void> => {
    if (depth > 4) return;
    let dirents: fs.Dirent[];
    try {
      dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const children = dirents.filter(
      (d) =>
        (d.isDirectory() || d.isSymbolicLink()) &&
        !d.name.startsWith(".") &&
        d.name !== "node_modules" &&
        path.join(dir, d.name) !== ROOT,
    );
    const checked = await Promise.all(
      children.map(async (d) => {
        const absPath = path.join(dir, d.name);
        const [hasManifest, isCheckout] = await Promise.all([
          exists(path.join(absPath, `${product().manifestYml}`)),
          exists(path.join(absPath, ".git")),
        ]);
        return { d, absPath, hasManifest, isCheckout };
      }),
    );
    for (const { d, absPath, hasManifest, isCheckout } of checked) {
      const relPath = relPrefix ? `${relPrefix}/${d.name}` : d.name;
      if (hasManifest) {
        const known = catalog[relPath]?.gh ?? null;
        const entry: RepoEntry = {
          name: d.name,
          relPath,
          absPath,
          hasManifest: true,
          alreadyAdded: isAdded(relPath, known),
          source: "local",
          gh: known,
        };
        entries.push(entry);
        if (!known)
          pending.push(
            getRemoteGh(absPath).then((gh) => {
              entry.gh = gh;
              entry.alreadyAdded = isAdded(relPath, gh);
            }),
          );
        seenRelPaths.add(relPath);
      } else if (!isCheckout) {
        await walkDir(absPath, relPath, depth + 1);
      }
    }
  };
  await walkDir(reposRoot, "", 0);

  const readDirs = async (dir: string): Promise<string[]> => {
    try {
      return (await fs.promises.readdir(dir, { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {
      return [];
    }
  };
  for (const repoName of await readDirs(DEN_SERVICES_DIR)) {
    const repoDirPath = path.join(DEN_SERVICES_DIR, repoName);
    const clones = await Promise.all(
      (await readDirs(repoDirPath)).map(async (branchName) => {
        const absPath = path.join(repoDirPath, branchName);
        const [isGit, hasManifest] = await Promise.all([
          exists(path.join(absPath, ".git")),
          exists(path.join(absPath, `${product().manifestYml}`)),
        ]);
        return { branchName, absPath, isGit, hasManifest };
      }),
    );
    for (const { branchName, absPath, isGit, hasManifest } of clones) {
      if (!isGit) continue;
      const key = `${repoName}::${branchName}`;
      if (seenRelPaths.has(key)) continue;
      const known = catalog[repoName]?.gh ?? null;
      const entry: RepoEntry = {
        name: repoName,
        relPath: repoName,
        absPath,
        hasManifest,
        alreadyAdded: isAdded(repoName, known),
        source: "managed",
        gh: known,
        currentBranch: branchName,
      };
      entries.push(entry);
      pending.push(
        Promise.all([
          known ? known : getRemoteGh(absPath),
          gitOut(absPath, ["rev-parse", "--abbrev-ref", "HEAD"]),
        ]).then(([gh, branch]) => {
          entry.gh = gh;
          entry.alreadyAdded = isAdded(repoName, gh);
          entry.currentBranch = branch ?? branchName;
        }),
      );
      seenRelPaths.add(key);
      seenRelPaths.add(repoName);
    }
  }

  for (const [relPath, entry] of Object.entries(catalog)) {
    if (seenRelPaths.has(relPath)) continue;
    const name = relPath.includes("/")
      ? relPath.slice(relPath.lastIndexOf("/") + 1)
      : relPath;
    const alreadyAdded =
      existingAddresses.has(relPath) ||
      (!!entry.gh && existingGhSlugs.has(entry.gh.toLowerCase()));
    entries.push({
      name,
      relPath,
      absPath: null,
      hasManifest: false,
      alreadyAdded,
      source: "catalog",
      gh: entry.gh ?? null,
    });
  }

  await Promise.all(pending);
  return entries;
}

type AvailableRepos = Awaited<ReturnType<typeof buildAvailableRepos>>;
const availableReposCache = singleFlight<AvailableRepos>(2_000);

export const WORKSPACES_SHAPE = {
  maps: [
    "workspaces",
    "resolvedDirs",
    "codeWorkspacePaths",
    "stackNamespaces",
    "hubUncovered",
    "hubElsewhere",
    "projectColours",
  ],
  lists: ["active", "projectOrder"],
  names: ["focus"],
} as const;

export function workspaceCreateRefusal(
  name: string | undefined,
): string | null {
  const refusal = workspaceNameRefusal(name, readWorkspacesFile().workspaces);
  if (refusal) return refusal;
  const slug = workspaceSlug(name!.trim())!;
  return reservedWorkspaceError(slug) ?? reservedWorkspaceError(name!.trim());
}

let wsAgentsOver: (() => AgentsResolved) | null = null;
export function setWorkspaceAgentsDeps(f: (() => AgentsResolved) | null): void {
  wsAgentsOver = f;
}
const wsAgentsDeps = (): AgentsResolved =>
  (wsAgentsOver ?? (() => webDeps()))();

export interface SeedResetDeps {
  isAgent: (req: http.IncomingMessage) => boolean;
  seed: () => { name: string; repos: string[] }[];
  audit: (req: http.IncomingMessage, line: string, refused?: boolean) => void;
}

export async function seedResetRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: SeedResetDeps,
): Promise<boolean> {
  if (pathname !== "/api/workspaces/seed") return false;
  if (req.method !== "POST") {
    sendJson(res, { ok: false, error: "POST only" }, 405);
    return true;
  }
  if (d.isAgent(req)) {
    const error = "Only a person can reset projects (this is an agent)";
    d.audit(req, error, true);
    sendJson(res, { ok: false, error }, 403);
    return true;
  }
  let body: unknown;
  try {
    body = JSON.parse((await readBody(req)) || "{}");
  } catch {
    body = null;
  }
  const keys =
    body && typeof body === "object" && !Array.isArray(body)
      ? Object.keys(body)
      : null;
  if (
    !keys ||
    keys.length !== 1 ||
    (body as Record<string, unknown>).reset !== true
  ) {
    sendJson(
      res,
      { ok: false, error: "The body is JSON: { reset: true }." },
      400,
    );
    return true;
  }
  try {
    const seeded = d.seed();
    d.audit(
      req,
      `reset to the blueprint: ${seeded.map((w) => `${w.name} (${w.repos.length} repos)`).join(", ") || "nothing to seed"}`,
    );
    sendJson(res, { ok: true, seeded });
  } catch (e) {
    const error = (e as Error).message;
    d.audit(req, error, true);
    sendJson(res, { ok: false, error }, 400);
  }
  return true;
}

function auditProject(
  req: http.IncomingMessage,
  op: FixtureProjectOp,
  slug: string,
  refused?: { code: string },
): void {
  recordAction(
    auditActorOf(req),
    {
      verb: "project",
      detail: `${op} ${slug}`,
      ...(refused ? { outcome: "refused" as const, reason: refused.code } : {}),
    },
    principalOf(req),
  );
}

function fixtureProjectRefused(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ask: Omit<FixtureProjectAsk, "testInstall" | "claimed" | "fixtureMade">,
): boolean {
  if (principalOf(req) !== FIXTURE_PRINCIPAL) return false;
  const refusal = fixtureProjectRefusal({
    ...ask,
    testInstall: fixtureTestInstall(),
    claimed: !fixturePersonOf(req),
    fixtureMade:
      readWorkspacesFile().workspaces[ask.slug]?.fixture_made === true,
  });
  if (!refusal) return false;
  auditProject(req, ask.op, ask.slug, refusal);
  sendJson(
    res,
    { ok: false, code: refusal.code, error: refusal.error },
    refusal.status,
  );
  return true;
}

export async function handleWorkspaceRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  url: URL,
  editors: EditorManager,
  github: GitHubService,
): Promise<void> {
  const focusWhy = agentFocusedReadRefusal(
    req,
    pathname,
    url.searchParams,
    getActiveWorkspace()?.name,
  );
  if (focusWhy)
    return sendJson(
      res,
      { ok: false, code: "agent_forbidden", error: focusWhy },
      403,
    );
  if (
    (req.method !== "GET" && req.method !== "HEAD") ||
    /\/(exec|sync)$/.test(pathname)
  )
    availableReposCache.clear();
  function computeCleanupTargets(wsName: string): {
    devManaged: Array<{ address: string; cloneDir: string }>;
    denManaged: Array<{ address: string; cloneDir: string }>;
  } {
    const wsFile = readWorkspacesFile();
    const ws = wsFile.workspaces[wsName];
    if (!ws) return { devManaged: [], denManaged: [] };

    const catalog = readCatalog();
    const reposRoot = getReposRoot();
    const wsDevRoot = path.join(reposRoot, wsName);

    const otherWorkspaces = Object.entries(wsFile.workspaces)
      .filter(([n]) => n !== wsName)
      .map(([, cfg]) => cfg);

    const devManaged: Array<{ address: string; cloneDir: string }> = [];
    const denManaged: Array<{ address: string; cloneDir: string }> = [];

    for (const [address, entry] of Object.entries(ws.services)) {
      if (entry.mode === "dev-managed") {
        if (entry.path?.startsWith(wsDevRoot) && fs.existsSync(entry.path)) {
          devManaged.push({ address, cloneDir: entry.path });
        }
      } else if (entry.mode === "managed") {
        const { repoName } = parseAddress(address, catalog);
        const branch = entry.branch ?? "main";
        const cloneDir = path.join(DEN_SERVICES_DIR, repoName, branch);
        if (!fs.existsSync(cloneDir)) continue;
        const usedByOther = otherWorkspaces.some((other) =>
          Object.entries(other.services).some(([addr, e]) => {
            if (e.mode !== "managed") return false;
            const { repoName: r } = parseAddress(addr, catalog);
            return r === repoName && (e.branch ?? "main") === branch;
          }),
        );
        if (!usedByOther) denManaged.push({ address, cloneDir });
      }
    }

    return { devManaged, denManaged };
  }

  function unpushedForDelete(wsName: string): {
    directory: RepoWork[];
    dev: RepoWork[];
    den: RepoWork[];
  } {
    const { devManaged, denManaged } = computeCleanupTargets(wsName);
    const of = (rows: { address: string; cloneDir: string }[]): RepoWork[] =>
      rows.flatMap((r) => {
        const w = unpushedWork(r.cloneDir, r.address.split("/").pop());
        return w ? [w] : [];
      });
    return {
      directory: unpushedUnder(workspaceDirectoryPath(wsName)),
      dev: of(devManaged),
      den: of(denManaged),
    };
  }

  const VSCODE_LIKE_EDITORS = new Set(["vscode", "cursor"]);

  if (pathname === "/api/workspaces") {
    if (req.method === "POST") {
      try {
        const body = await readBody(req);
        const parsed = JSON.parse(body) as {
          name?: string;
          action?:
            | "activate"
            | "deactivate"
            | "focus"
            | "use"
            | "rename"
            | "legacy-default";
          to?: string;
          answer?: LegacyDefaultAnswer;
        };
        if (!parsed.name) return send400(res, "name required");
        const name = resolveWorkspaceInput(parsed.name);
        const act = parsed.action ?? "use";
        if (act === "legacy-default") {
          if (fixtureProjectRefused(req, res, { op: "rename", slug: name }))
            return;
          answerLegacyDefault(parsed.answer ?? "keep", parsed.to);
          return sendJson(res, { ok: true });
        }
        if (fixtureProjectRefused(req, res, { op: act, slug: name })) return;
        if (act === "rename") {
          if (!readWorkspacesFile().workspaces[name])
            return send400(res, `no project "${parsed.name}"`);
          renameWorkspace(name, String(parsed.to ?? ""));
          const file = readWorkspacesFile();
          return sendJson(res, {
            ok: true,
            slug: name,
            name: file.workspaces[name]?.name ?? name,
          });
        }
        let released: Awaited<ReturnType<typeof releaseWorkspaceDaemons>> = [];
        switch (act) {
          case "activate":
            activateWorkspace(name);
            break;
          case "deactivate":
            deactivateWorkspace(name);
            released = await releaseWorkspaceDaemons(name);
            break;
          case "focus":
            setFocusedWorkspace(name);
            break;
          case "use":
            setActiveWorkspace(name);
            break;
          default: {
            const _exhaustive: never = act;
            return send400(res, `unknown action: ${String(_exhaustive)}`);
          }
        }
        if (act === "activate" || act === "deactivate")
          auditProject(req, act, name);
        const file = readWorkspacesFile();
        return sendJson(res, {
          ok: true,
          active: file.active,
          focus: file.focus,
          released,
        });
      } catch (e) {
        return send400(res, `Invalid request: ${(e as Error).message}`);
      }
    }
    if (req.method === "DELETE") {
      try {
        const body = await readBody(req);
        const parsed = JSON.parse(body) as {
          name?: string;
          cleanupDirectory?: boolean;
          cleanupDev?: boolean;
          cleanupDen?: boolean;
          deleteUnpushed?: boolean;
          agents?: string;
          agentsTo?: string;
          cliDefault?: string;
        };
        const { cleanupDirectory, cleanupDev, cleanupDen } = parsed;
        if (!parsed.name) return send400(res, "name required");
        const name = resolveWorkspaceInput(parsed.name);
        const cliDefault = parsed.cliDefault
          ? resolveWorkspaceInput(parsed.cliDefault)
          : undefined;
        if (
          cliDefault !== undefined &&
          (cliDefault === name || !readWorkspacesFile().workspaces[cliDefault])
        )
          return sendJson(
            res,
            {
              ok: false,
              error: `no other project "${parsed.cliDefault}" to make the CLI default`,
              code: "unknown_cli_default",
            },
            400,
          );
        if (
          fixtureProjectRefused(req, res, {
            op: "delete",
            slug: name,
            flags: { cleanupDirectory, cleanupDev, cleanupDen },
            ...(parsed.agents !== undefined ? { agents: parsed.agents } : {}),
          })
        )
          return;
        if (
          parsed.agents !== undefined &&
          parsed.agents !== "stop" &&
          parsed.agents !== "move"
        )
          return send400(res, "agents must be stop or move");
        const deleteUnpushed = parsed.deleteUnpushed === true;
        if (cleanupDirectory || cleanupDev || cleanupDen) {
          const found = unpushedForDelete(name);
          const asked = {
            directory: cleanupDirectory ? found.directory : [],
            dev: cleanupDev ? found.dev : [],
            den: cleanupDen ? found.den : [],
          };
          if (
            !deleteUnpushed &&
            asked.directory.length + asked.dev.length + asked.den.length > 0
          )
            return sendJson(
              res,
              {
                ok: false,
                code: UNPUSHED_CODE,
                error: UNPUSHED_ERROR,
                unpushed: asked,
              },
              409,
            );
        }
        let agentsDone: Awaited<ReturnType<typeof disposeWorkspaceAgents>>;
        try {
          agentsDone = await disposeWorkspaceAgents(
            wsAgentsDeps(),
            name,
            parsed.agents as "stop" | "move" | undefined,
            parsed.agentsTo
              ? resolveWorkspaceInput(parsed.agentsTo)
              : undefined,
          );
        } catch (e) {
          if (!(e instanceof AgentError)) throw e;
          return sendJson(
            res,
            {
              ok: false,
              error: e.message,
              ...(e.code ? { code: e.code } : {}),
              ...(e.code === "has_agents"
                ? { agents: await workspaceAgents(wsAgentsDeps(), name) }
                : {}),
            },
            e.status,
          );
        }

        const notDeleted: string[] = [];
        const remove = (where: string, rm: () => void) => {
          try {
            rm();
          } catch (e) {
            if (e instanceof UnpushedWorkError) throw e;
            notDeleted.push(`${where} (${(e as Error).message})`);
          }
        };
        try {
          if (cleanupDirectory)
            remove(workspaceDirectoryPath(name), () =>
              deleteWorkspaceDirectory(name, { deleteUnpushed }),
            );
          if (cleanupDev || cleanupDen) {
            const { devManaged, denManaged } = computeCleanupTargets(name);
            const clones = [
              ...(cleanupDev ? devManaged : []),
              ...(cleanupDen ? denManaged : []),
            ];
            for (const { cloneDir } of clones)
              remove(cloneDir, () =>
                fs.rmSync(cloneDir, { recursive: true, force: true }),
              );
          }
        } catch (e) {
          if (!(e instanceof UnpushedWorkError)) throw e;
          return sendJson(
            res,
            {
              ok: false,
              code: UNPUSHED_CODE,
              error: UNPUSHED_ERROR,
              unpushed: { directory: e.work, dev: [], den: [] },
            },
            409,
          );
        }
        if (notDeleted.length)
          return sendJson(
            res,
            {
              ok: false,
              code: "folder_not_deleted",
              error: `Not deleted: ${notDeleted.join("; ")}. The project is still listed; try again once it can be removed.`,
              notDeleted,
            },
            500,
          );

        deleteWorkspaceConfig(name);
        if (cliDefault) setActiveWorkspace(cliDefault);
        auditProject(req, "delete", name);
        return sendJson(res, { ok: true, ...agentsDone });
      } catch (e) {
        return send400(res, `Invalid request: ${(e as Error).message}`);
      }
    }
    migrateLegacyDefault(() => listRecords(getStateDir()));
    const wsFile = readWorkspacesFile();
    const reposRoot = getReposRoot();
    const resolvedDirs: Record<string, string> = {};
    for (const [name, ws] of Object.entries(wsFile.workspaces))
      resolvedDirs[name] = resolveWorkspaceDir(name, ws, reposRoot);
    const editor = readUserConfig().editor ?? "";
    const catalog = readCatalog();
    const codeWorkspacePaths: Record<string, string> = {};

    if (VSCODE_LIKE_EDITORS.has(editor)) {
      for (const [name, ws] of Object.entries(wsFile.workspaces)) {
        try {
          codeWorkspacePaths[name] = generateVSCodeWorkspace(name, ws, catalog);
        } catch {
          /* empty */
        }
      }
    } else if (
      JETBRAINS_EDITORS.has(editor) ||
      editors.isTerminalEditor(editor)
    ) {
      syncJetBrainsWorkspaceSymlinks(wsFile);
    }

    const stackNamespaces = Object.fromEntries(
      stackNamespaceRows(Object.keys(wsFile.workspaces)).map((r) => [
        r.workspace,
        r,
      ]),
    );
    const { projectSync } = await import("../ui/server/hub-sync-service.js");
    const sync = projectSync();
    const hubUncovered = Object.fromEntries(
      Object.keys(wsFile.workspaces)
        .map((ws) => [ws, sync.uncoveredFor(ws)] as const)
        .filter(([, u]) => u.length),
    );
    const { hubElsewhereMap } = await import("../hub-link/hub-project-link.js");
    const hubElsewhere = hubElsewhereMap(
      Object.keys(wsFile.workspaces),
      () => wsFile,
    );
    const { shellPrefs } = await import("../ui/server/shell-prefs.js");
    const prefs = shellPrefs(readUserConfig().shell);
    const projectOrder = prefs.projectOrder;
    const projectColours = prefs.projectColours;
    const body = {
      ...wsFile,
      ...legacyDefaultFields(),
      resolvedDirs,
      codeWorkspacePaths,
      stackNamespaces,
      hubUncovered,
      hubElsewhere,
      projectOrder,
      projectColours,
    };
    const keep = agentRowFilter(req);
    return sendJson(
      res,
      keep ? narrowByWorkspace(body, keep, WORKSPACES_SHAPE) : body,
    );
  }

  if (pathname === "/api/workspaces/rename" && req.method === "POST") {
    try {
      const { oldName, newName } = JSON.parse(await readBody(req)) as {
        oldName?: string;
        newName?: string;
      };
      if (!oldName || !newName)
        return send400(res, "oldName and newName required");
      const slug = resolveWorkspaceInput(oldName);
      if (!readWorkspacesFile().workspaces[slug])
        return send400(res, `Project "${oldName}" not found`);
      renameWorkspace(slug, newName);
      return sendJson(res, { ok: true, slug, name: newName.trim() });
    } catch (e) {
      return send400(res, `Rename failed: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/workspaces/cleanup-preview" && req.method === "GET") {
    const wsName = url.searchParams.get("name");
    if (!wsName) return send400(res, "name required");
    const name = resolveWorkspaceInput(wsName);
    const agents = await workspaceAgents(wsAgentsDeps(), name).catch(() => []);
    return sendJson(res, {
      ...computeCleanupTargets(name),
      unpushed: unpushedForDelete(name),
      agents,
    });
  }

  if (
    await seedResetRoute(req, res, pathname, {
      isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
      seed: () =>
        isMultiBlueprint()
          ? seedBlueprintWorkspaces()
          : [
              {
                repos: seedDefaultWorkspace(),
                name: blueprintKey(readWorkspacesFile()),
              },
            ],
      audit: (r, line, refused) =>
        recordAction(
          auditActorOf(r),
          refused
            ? {
                verb: "workspace-seed-reset",
                detail: "",
                outcome: "refused",
                reason: line,
              }
            : { verb: "workspace-seed-reset", detail: line },
          principalOf(r),
        ),
    })
  )
    return;

  if (pathname === "/api/workspaces/create" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const { name } = JSON.parse(body) as { name?: string };
      const refusal = workspaceCreateRefusal(name);
      if (refusal || !name) return send400(res, refusal ?? "name required");
      if (
        fixtureProjectRefused(req, res, {
          op: "create",
          slug: workspaceSlug(name) ?? name.trim(),
        })
      )
        return;
      const slug = createWorkspace(
        name,
        { services: {} },
        { fixtureMade: principalOf(req) === FIXTURE_PRINCIPAL },
      );
      auditProject(req, "create", slug);
      return sendJson(res, { ok: true, name: name.trim(), slug });
    } catch (e) {
      return send400(res, `Invalid request: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/github/branches" && req.method === "GET") {
    const gh = url.searchParams.get("gh") ?? "";
    return sendJson(res, github.listBranches(gh));
  }

  if (pathname === "/api/github/repos" && req.method === "GET") {
    const forceRefresh = url.searchParams.get("refresh") === "1";
    return sendJson(res, github.listOrgRepos(forceRefresh));
  }

  if (pathname === "/api/workspaces/available-repos" && req.method === "GET") {
    const wsOverride = url.searchParams.get("workspace");
    return sendJson(
      res,
      await availableReposCache.get(
        wsOverride ?? "",
        () => buildAvailableRepos(wsOverride),
        url.searchParams.get("refresh") === "1",
      ),
    );
  }

  if (pathname === "/api/workspaces/services/autostart") {
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end();
      return;
    }
    try {
      const body = await readBody(req);
      const { workspace, repo, autostart } = JSON.parse(body) as {
        workspace?: string;
        repo?: string;
        autostart?: boolean;
      };
      if (!workspace || !repo)
        return send400(res, "a project and a repo are required");
      if (typeof autostart !== "boolean")
        return send400(res, '"autostart" boolean required');
      const file = readWorkspacesFile();
      const ws = file.workspaces[workspace];
      if (!ws) return send400(res, `Unknown project "${workspace}"`);
      const catalog = readCatalog();
      const keys = Object.keys(ws.services).filter(
        (k) => parseAddress(k, catalog).repoName === repo,
      );
      if (keys.length === 0)
        return send400(res, `"${repo}" is not in project "${workspace}"`);
      for (const k of keys) {
        if (autostart) delete ws.services[k].autostart;
        else ws.services[k].autostart = false;
      }
      writeWorkspacesFile(file);
      return sendJson(res, { ok: true, repo, autostart });
    } catch (e) {
      return send400(res, `Invalid request: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/workspaces/services/mode") {
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end();
      return;
    }
    try {
      const body = await readBody(req);
      const { workspace, repo, mode, branch } = JSON.parse(body) as {
        workspace?: string;
        repo?: string;
        mode?: string;
        branch?: string;
      };
      if (!workspace || !repo)
        return send400(res, "a project and a repo are required");
      if (mode !== "dev-managed" && mode !== "managed")
        return send400(res, 'mode must be "dev-managed" or "managed"');
      const file = readWorkspacesFile();
      const wsCfg = file.workspaces[workspace];
      if (!wsCfg) return send400(res, `Unknown project "${workspace}"`);
      const catalog = readCatalog();
      const keys = Object.keys(wsCfg.services).filter(
        (k) => parseAddress(k, catalog).repoName === repo,
      );
      if (keys.length === 0)
        return send400(res, `"${repo}" is not in project "${workspace}"`);

      let localPath: string | undefined;
      if (mode === "dev-managed") {
        localPath = path.join(getReposRoot(), repo);
        if (!fs.existsSync(localPath)) {
          return send400(
            res,
            `No local checkout found at ${localPath} — clone it there first, or use ${product().cli} register for a custom path`,
          );
        }
      }
      const effectiveBranch = branch ?? "main";
      for (const k of keys) {
        const keepOff = wsCfg.services[k]?.autostart === false;
        wsCfg.services[k] = {
          mode,
          ...(mode === "dev-managed" && localPath ? { path: localPath } : {}),
          ...(mode === "managed" ? { branch: effectiveBranch } : {}),
          ...(keepOff ? { autostart: false } : {}),
        };
      }
      writeWorkspacesFile(file);
      return sendJson(res, {
        ok: true,
        repo,
        mode,
        ...(localPath ? { path: localPath } : {}),
        ...(mode === "managed" ? { branch: effectiveBranch } : {}),
      });
    } catch (e) {
      return send400(res, `Invalid request: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/workspaces/services") {
    if (req.method === "POST") {
      try {
        const body = await readBody(req);
        const {
          workspace,
          address,
          mode,
          linkedPath,
          branch,
          ghSlug,
          subfolder,
          newBranch,
        } = JSON.parse(body) as {
          workspace?: string;
          address?: string;
          mode?: "dev-managed" | "managed";
          linkedPath?: string;
          branch?: string;
          ghSlug?: string;
          subfolder?: string;
          newBranch?: string;
        };
        if (!address || !mode) return send400(res, "address and mode required");

        const SAFE_BRANCH_RE = /^[a-zA-Z0-9._/-]+$/;
        if (branch && !SAFE_BRANCH_RE.test(branch))
          return send400(res, "invalid branch name");
        if (newBranch && !SAFE_BRANCH_RE.test(newBranch))
          return send400(res, "invalid newBranch name");
        if (ghSlug && !isRepoName(ghSlug))
          return send400(res, "invalid ghSlug");
        if (
          subfolder &&
          (!/^[a-zA-Z0-9._/-]+$/.test(subfolder) ||
            subfolder.split("/").includes("..") ||
            path.isAbsolute(subfolder))
        )
          return send400(res, "invalid subfolder");

        const file = readWorkspacesFile();
        const wsName = workspace ?? file.focus ?? file.active[0];
        if (!wsName || !file.workspaces[wsName])
          return send400(res, `project "${wsName ?? ""}" not found`);

        let catalog = readCatalog();
        const { repoName } = parseAddress(address, catalog);
        const catalogKey = catalog[repoName] ? repoName : address;

        let resolvedPath = linkedPath;
        if (!resolvedPath && ghSlug) {
          const leafName = address.includes("/")
            ? address.slice(address.lastIndexOf("/") + 1)
            : address;
          if (mode === "dev-managed") {
            const parts = [DEN_WORKSPACES_DIR, wsName];
            if (subfolder) parts.push(...subfolder.split("/").filter(Boolean));
            parts.push(leafName);
            const targetDir = path.join(...parts);
            resolvedPath = ensureDevManagedClone(
              targetDir,
              ghSlug,
              branch ?? "main",
            );
            if (newBranch && resolvedPath) {
              execSync(`git checkout -b "${newBranch}"`, {
                cwd: resolvedPath,
                stdio: "ignore",
              });
            }
          } else {
            if (newBranch) {
              ensureManagedServiceCloneNewBranch(
                catalogKey,
                ghSlug,
                branch ?? "main",
                newBranch,
              );
            } else {
              ensureManagedServiceClone(catalogKey, ghSlug, branch ?? "main");
            }
          }
        }

        if (!catalog[catalogKey]) {
          if (mode === "dev-managed" && (resolvedPath || ghSlug)) {
            upsertCatalogEntry(catalogKey, { gh: ghSlug ?? "" });
            catalog = readCatalog();
          } else if (mode === "managed" && ghSlug) {
            upsertCatalogEntry(catalogKey, { gh: ghSlug });
            catalog = readCatalog();
          } else {
            return send400(
              res,
              `"${catalogKey}" is not in the catalog — register it first`,
            );
          }
        }

        const effectiveBranch = newBranch ?? branch ?? "main";
        const prevEntry = file.workspaces[wsName].services[address];
        file.workspaces[wsName].services[address] = {
          mode,
          ...(mode === "dev-managed" && resolvedPath
            ? { path: resolvedPath }
            : {}),
          ...(mode === "managed" ? { branch: effectiveBranch } : {}),
          ...(prevEntry?.autostart === false ? { autostart: false } : {}),
        };
        writeWorkspacesFile(file);

        const missingDeps: string[] = [];
        try {
          const wsConfig = file.workspaces[wsName];
          const resolved = resolveServiceSource(
            address,
            wsName,
            wsConfig,
            catalog,
          );
          if (resolved) {
            const manifest = readManifest(resolved.repoPath);
            const { subsystem } = parseAddress(address, catalog);
            const deps = manifest?.services?.[subsystem]?.depends_on ?? [];
            const existingAddresses = new Set(Object.keys(wsConfig.services));
            for (const rawDep of deps) {
              const dep = depService(rawDep);
              const { repoName: depRepo } = parseAddress(dep, catalog);
              if (
                !existingAddresses.has(dep) &&
                !existingAddresses.has(depRepo)
              )
                missingDeps.push(dep);
            }
          }
        } catch {
          /* empty */
        }

        let setupStarted = false;
        try {
          const addedManifest = resolvedPath
            ? readManifest(resolvedPath)
            : null;
          const { subsystem: addedSubsystem } = parseAddress(address, catalog);
          const setupDef =
            addedManifest?.services?.[addedSubsystem]?.commands?.local?.setup;
          setupStarted = !!setupDef;
        } catch {
          /* empty */
        }

        return sendJson(res, { ok: true, missingDeps, setupStarted });
      } catch (e) {
        return send400(res, `Invalid request: ${(e as Error).message}`);
      }
    }
    if (req.method === "DELETE") return removeServiceRoute(req, res);
  }

  if (pathname === "/api/workspaces/services/restore" && req.method === "POST")
    return restoreServiceRoute(req, res);

  if (pathname === "/api/workspaces/settings") {
    if (req.method === "GET") {
      const wsName =
        url.searchParams.get("workspace") ?? getActiveWorkspace()?.name;
      if (!wsName)
        return sendJson(res, {
          editor: null,
          ...projectApprovals(undefined),
          ...hubLoopFields(undefined),
        });
      const file = readWorkspacesFile();
      const ws = file.workspaces[wsName];
      return sendJson(res, {
        editor: ws?.editor ?? null,
        ...projectApprovals(ws?.approvals),
        ...hubLoopFields(ws),
        ...projectSettingFields(wsName, ws),
      });
    }
    if (req.method === "POST") {
      try {
        const body = JSON.parse(await readBody(req)) as {
          workspace?: string;
          editor?: string | null;
          approvals_policy?: unknown;
          approvals_watch?: unknown;
          approvals_critical?: unknown;
          hub_delivery_loop?: unknown;
          hub_delivery_loop_extra?: unknown;
          agents_max_per_project?: unknown;
        };
        const wsName = body.workspace ?? getActiveWorkspace()?.name;
        if (!wsName) return send400(res, "a project is required");
        const file = readWorkspacesFile();
        const ws = file.workspaces[wsName];
        if (!ws) return send400(res, `Project "${wsName}" not found`);
        const policyKeys = (
          [
            "approvals_policy",
            "approvals_watch",
            "approvals_critical",
            "hub_delivery_loop",
            "hub_delivery_loop_extra",
            "agents_max_per_project",
          ] as const
        ).filter((k) => body[k] !== undefined);
        if (policyKeys.length && (agentPrincipalOf(req) || auditActorOf(req))) {
          const loop = policyKeys.some((k) =>
            k.startsWith("hub_delivery_loop"),
          );
          const cap = policyKeys.includes("agents_max_per_project");
          return sendJson(
            res,
            {
              ok: false,
              error: loop
                ? `only a person can change ${policyKeys.join(", ")}, in Project setup`
                : cap
                  ? `only a person can change ${policyKeys.join(", ")}: an agent asks with project_agent_cap`
                  : `only a person can change ${policyKeys.join(", ")}: an agent asks with approval_policy`,
            },
            403,
          );
        }
        if (body.editor === null || body.editor === "") {
          delete ws.editor;
        } else if (body.editor !== undefined) {
          if (!editors.isKnownEditor(body.editor))
            return send400(res, `Unknown editor "${body.editor}"`);
          ws.editor = body.editor;
        }
        if (
          body.hub_delivery_loop !== undefined ||
          body.hub_delivery_loop_extra !== undefined
        ) {
          const h = patchProjectHubLoop(
            ws as unknown as Record<string, unknown>,
            body,
          );
          if (!h.ok) return send400(res, h.error);
        }
        if (
          body.approvals_policy !== undefined ||
          body.approvals_watch !== undefined ||
          body.approvals_critical !== undefined
        ) {
          const a = patchApprovals(
            ws.approvals,
            {
              policy: body.approvals_policy,
              watch: body.approvals_watch,
              critical: body.approvals_critical,
            },
            `workspaces.${wsName}.approvals`,
          );
          if (!a.ok) return send400(res, a.error);
          if (a.value) ws.approvals = a.value;
          else delete ws.approvals;
        }
        if (body.agents_max_per_project !== undefined) {
          const v = body.agents_max_per_project;
          const bad = projectCapValueError(wsName, v);
          if (bad) return send400(res, bad);
          const agents = { ...(ws.agents ?? {}) };
          if (v === null || v === 0) delete agents.max_per_project;
          else agents.max_per_project = v;
          if (Object.keys(agents).length) ws.agents = agents;
          else delete ws.agents;
        }
        writeWorkspacesFile(file);
        return sendJson(res, {
          ok: true,
          editor: ws.editor ?? null,
          ...projectApprovals(ws.approvals),
          ...hubLoopFields(ws),
          ...projectSettingFields(wsName, ws),
        });
      } catch (e) {
        return send400(res, `Invalid request: ${(e as Error).message}`);
      }
    }
  }

  if (pathname === "/api/workspaces/deps-check" && req.method === "GET") {
    const wsOverride = url.searchParams.get("workspace");
    const wsFile = wsOverride ? readWorkspacesFile() : null;
    const ws =
      wsOverride && wsFile?.workspaces[wsOverride]
        ? { name: wsOverride, config: wsFile!.workspaces[wsOverride] }
        : getActiveWorkspace();
    if (!ws) return sendJson(res, []);
    const catalog = readCatalog();
    return sendJson(res, computeMissingDeps(ws.config, catalog, ws.name));
  }

  if (pathname === "/api/graph" && req.method === "GET") {
    const seed = url.searchParams.get("seed") ?? undefined;
    const wsParam = url.searchParams.get("workspace") ?? undefined;
    if (wsParam && !getWorkspaceByName(wsParam))
      return send400(res, `unknown project "${wsParam}"`);
    try {
      const graph = seed
        ? deriveGraph({ scope: "closure", seed, workspace: wsParam })
        : deriveGraph({ scope: "all", workspace: wsParam });
      return sendJson(res, { ...graph, order: orderForUp(graph) });
    } catch (e) {
      return send400(res, `graph derivation failed: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/applications" && req.method === "GET") {
    const wsParam = url.searchParams.get("workspace") ?? undefined;
    if (wsParam && !getWorkspaceByName(wsParam))
      return send400(res, `unknown project "${wsParam}"`);
    try {
      return sendJson(res, loadApplicationTree(wsParam));
    } catch (e) {
      return send400(res, `applications failed: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/workspace/exec") {
    if (!readMethodOnly(req, res)) return;
    const cmd = url.searchParams.get("cmd");
    if (!cmd) return send400(res, "cmd required");

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    let cancelled = false;
    let activeProc: ReturnType<typeof runServiceCommand>["proc"] | null = null;
    let activeDetachTimer: ReturnType<typeof setTimeout> | null = null;
    req.on("close", () => {
      cancelled = true;
      if (activeDetachTimer !== null) {
        clearTimeout(activeDetachTimer);
        activeDetachTimer = null;
      }
      if (activeProc) {
        try {
          activeProc.kill();
        } catch {
          /* empty */
        }
        activeProc = null;
      }
    });

    const emit = watchSudo((obj: unknown): void => {
      if (cancelled) return;
      try {
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
      } catch {
        cancelled = true;
      }
    });

    const wsParam = url.searchParams.get("workspace");
    if (wsParam && !isWorkspaceActive(wsParam)) {
      emit({
        type: "error",
        text: `Project "${wsParam}" is not active — activate it first`,
      });
      emit({ type: "done", exitCode: 1, duration: 0 });
      res.end();
      return;
    }
    const ws = wsParam ? getWorkspaceByName(wsParam) : getActiveWorkspace();
    if (!ws) {
      emit({ type: "error", text: "No active project" });
      emit({ type: "done", exitCode: 1, duration: 0 });
      res.end();
      return;
    }

    const catalog = readCatalog();
    const inProject = listWorkspaceServices(ws.config, catalog, ws.name);
    const allServices = inProject.filter((s) => repoHasRuntime(s.repoPath));
    if (allServices.length === 0) {
      if (inProject.length > 0) {
        emit({
          type: "line",
          text: `Nothing to run: no repo in this project has a runtime of its own (${[...new Set(inProject.map((s) => s.repoName))].join(", ")})`,
        });
        emit({ type: "done", exitCode: 0, duration: 0 });
      } else {
        emit({ type: "error", text: "No services in active project" });
        emit({ type: "done", exitCode: 1, duration: 0 });
      }
      res.end();
      return;
    }

    const addressFilter = url.searchParams.get("addresses");
    const addressSet = addressFilter
      ? new Set(addressFilter.split(",").map((a) => a.trim()))
      : null;
    const startingCmd = cmd === "up" || cmd === "restart";
    const noAutostart = startingCmd
      ? noAutostartRepos(ws.config, catalog)
      : new Set<string>();

    const seedRepo =
      startingCmd || cmd === "down" ? url.searchParams.get("seed") : null;
    let closureRepos: Set<string> | null = null;
    if (seedRepo && cmd === "down") {
      const graph = deriveGraph({ scope: "all", workspace: ws.name });
      const { order } = deriveStartTargets(graph, seedRepo);
      closureRepos = new Set(order);
      emit({
        type: "line",
        text: `${seedRepo}: stopping with dependencies — ${[...order].reverse().join(" → ")}`,
      });

      const atRisk = new Set<string>();
      for (const e of graph.edges) {
        if (e.kind === "jwks" || e.ordering === false) continue;
        if (!closureRepos.has(e.to) || closureRepos.has(e.from)) continue;
        if (allServices.some((s) => s.repoName === e.from)) atRisk.add(e.from);
      }
      if (atRisk.size > 0) {
        emit({
          type: "line",
          text: `⚠ also depends on what this stops: ${[...atRisk].sort().join(", ")} — stop or restart them if they misbehave`,
        });
      }

      const missing = order.filter(
        (r) => !allServices.some((s) => s.repoName === r),
      );
      if (missing.length > 0) {
        emit({
          type: "line",
          text: `Not in this project, skipping: ${missing.join(", ")}`,
        });
      }
    } else if (seedRepo) {
      const { order } = deriveStartTargets(
        deriveGraph({ scope: "all", workspace: ws.name }),
        seedRepo,
      );
      if (order.length === 0) {
        emit({
          type: "error",
          text: `${seedRepo} has no derived dependency closure — is it in this project?`,
        });
        emit({ type: "done", exitCode: 1, duration: 0 });
        res.end();
        return;
      }
      const policy = filterClosureForStart(order, seedRepo, noAutostart);
      closureRepos = new Set(policy.start);
      const offInClosure = policy.skippedOff;
      emit({
        type: "line",
        text: `${seedRepo}: starting with dependencies — ${[...closureRepos].join(" → ")}`,
      });
      if (offInClosure.length > 0) {
        emit({
          type: "line",
          text: `Skipping (auto-start off): ${offInClosure.join(", ")} (toggle in the card ⋮ menu)`,
        });
      }
      const missing = [...closureRepos].filter(
        (r) => !allServices.some((s) => s.repoName === r),
      );
      if (missing.length > 0) {
        emit({
          type: "line",
          text: `Not in this project, skipping: ${missing.join(", ")}`,
        });
      }
    }

    const skippedOff: string[] = [];
    const addresses = allServices
      .map((s) => s.address)
      .filter((a) => {
        if (addressSet) return addressSet.has(a);
        const repoName = parseAddress(a, catalog).repoName;
        if (closureRepos) return closureRepos.has(repoName);
        if (noAutostart.has(repoName)) {
          skippedOff.push(a);
          return false;
        }
        return true;
      });

    if (skippedOff.length > 0) {
      emit({
        type: "line",
        text: `Skipping (auto-start off): ${skippedOff.join(", ")} (toggle in the card ⋮ menu, or start from its tab)`,
      });
    }

    if (addresses.length === 0) {
      emit({ type: "done", exitCode: 0, duration: 0 });
      res.end();
      return;
    }

    let ordered: string[];
    try {
      const rank = new Map(
        orderForUp(deriveGraph({ scope: "all", workspace: ws.name })).map(
          (repo, i) => [repo, i],
        ),
      );
      const rankOf = (addr: string): number =>
        rank.get(parseAddress(addr, catalog).repoName) ??
        Number.MAX_SAFE_INTEGER;
      const sorted = [...addresses].sort((a, b) => rankOf(a) - rankOf(b));
      ordered = cmd === "down" ? sorted.reverse() : sorted;
    } catch (e) {
      emit({ type: "error", text: (e as Error).message });
      emit({ type: "done", exitCode: 1, duration: 0 });
      res.end();
      return;
    }

    if (startingCmd) {
      const resolvedCache = new Map<string, ResolvedService | null>();
      const resolveCached = (addr: string): ResolvedService | null => {
        if (!resolvedCache.has(addr))
          resolvedCache.set(addr, resolveService(addr, ws.name));
        return resolvedCache.get(addr) ?? null;
      };
      const waitDepsCache = new Map<string, string[]>();
      let announced = false;
      try {
        const expansion = await expandSameRepoWaitDeps(ordered, {
          repoOf: (addr) => parseAddress(addr, catalog).repoName,
          waitDepsOf: (addr) => {
            if (!waitDepsCache.has(addr))
              waitDepsCache.set(
                addr,
                getWaitDeps(addr, catalog, ws.config, ws.name),
              );
            return waitDepsCache.get(addr) ?? [];
          },
          identityOf: (addr) => {
            const r = resolveCached(addr);
            return r ? `${r.repoName}/${r.subsystem}` : addr;
          },
          isFailing: async (addr) => {
            if (cancelled) return false;
            const depResolved = resolveCached(addr);
            if (!depResolved) return false;
            if (!announced) {
              announced = true;
              emit({ type: "line", text: "checking dependency health…" });
            }
            const h = await checkServiceHealth(depResolved, "local");
            return h.health === "error";
          },
        });
        ordered = expansion.ordered;
        if (expansion.added.length > 0) {
          const verb = cmd === "restart" ? "Restarting" : "Starting";
          emit({
            type: "line",
            text: `${verb} required same-system dependencies first: ${expansion.added.join(", ")}`,
          });
        }
      } catch (e) {
        emit({
          type: "line",
          text: `⚠ could not expand dependencies (${(e as Error).message}) — starting as requested`,
        });
      }
    }

    if (cmd === "setup") {
      const chosenByRepo = new Map<string, string>();
      const skippedDev: string[] = [];
      for (const addr of ordered) {
        const r = resolveService(addr, ws.name);
        if (!r) continue;
        if (!addressSet && r.mode === "dev-managed") {
          const repoName = parseAddress(addr, catalog).repoName;
          if (!skippedDev.includes(repoName)) skippedDev.push(repoName);
          continue;
        }
        const m = readManifest(r.repoPath);
        const hasSetup =
          "setup" in (m?.services?.[r.subsystem]?.commands?.local ?? {});
        if (!hasSetup) continue;
        const repoName = parseAddress(addr, catalog).repoName;
        const isEntry = m?.entrypoint ? r.subsystem === m.entrypoint : false;
        if (isEntry || !chosenByRepo.has(repoName))
          chosenByRepo.set(repoName, addr);
      }
      const keep = new Set(chosenByRepo.values());
      ordered = ordered.filter((addr) => keep.has(addr));
      if (skippedDev.length > 0) {
        emit({
          type: "line",
          text: `Skipping dev-managed (your own checkouts): ${skippedDev.join(", ")} — run setup from each card's ⋮ menu to include one`,
        });
      }
    }

    const startTime = Date.now();
    let overallExit = 0;
    let ranCount = 0;
    const preparedSecrets = new Map<number, Record<string, string>>();

    const runNext = (i: number): void => {
      if (cancelled) {
        try {
          res.end();
        } catch {
          /* empty */
        }
        return;
      }
      if (i >= ordered.length) {
        if (ranCount === 0) {
          emit({
            type: "line",
            text: `No services in this project have a "${cmd}" command.`,
          });
        }
        emit({
          type: "done",
          exitCode: overallExit,
          duration: Date.now() - startTime,
        });
        res.end();
        return;
      }

      const address = ordered[i];

      const resolved = resolveService(address, ws.name);
      const svcRepoName = resolved?.repoName ?? address;
      const svcSubsystem = resolved?.subsystem ?? address;

      if (resolved) {
        if (resolved.mode === "managed" && !fs.existsSync(resolved.repoPath)) {
          emit({
            type: "line",
            text: `  ${address}: not cloned yet — run Sync to clone it, then retry ${cmd}`,
          });
          runNext(i + 1);
          return;
        }
        if (cmd === "up" || cmd === "restart") {
          const secrets = checkRepoSecrets(resolved.repoPath);
          if (secrets && !secrets.ok) {
            for (const line of describeSecretsCheck(
              resolved.repoName,
              secrets,
            )) {
              emit({ type: "line", text: `  ${line}` });
            }
            runNext(i + 1);
            return;
          }
        }
        const remote = placementRefusal(
          address,
          servicePlacement(
            readManifest(resolved.repoPath),
            resolved.subsystem,
            "local",
          ),
          () => false,
          cmd,
        );
        if (remote) {
          emit({ type: "line", text: `  ${remote}` });
          runNext(i + 1);
          return;
        }
        const svcCmds = localCommandsFor(resolved, ws.name);
        const hasCmd =
          cmd === "down" ||
          Object.prototype.hasOwnProperty.call(svcCmds, cmd) ||
          (cmd === "restart" &&
            Object.prototype.hasOwnProperty.call(svcCmds, "up"));
        if (!hasCmd) {
          runNext(i + 1);
          return;
        }
      }

      if ((cmd === "up" || cmd === "restart") && !preparedSecrets.has(i)) {
        void (async () => {
          const r = await prepareServiceSecretEnv(address, "up", ws.name);
          if (cancelled) return;
          if (!r.ok) {
            ranCount++;
            overallExit = 1;
            emit({ type: "label", text: address });
            emit({ type: "error", text: r.message });
            emit({
              type: "svc-done",
              address,
              exitCode: 1,
              repoName: svcRepoName,
              subsystem: svcSubsystem,
            });
            runNext(i + 1);
            return;
          }
          preparedSecrets.set(i, r.secretEnv);
          runNext(i);
        })();
        return;
      }

      ranCount++;

      emit({ type: "label", text: address });

      let detachFired = false;
      let detachTimer: ReturnType<typeof setTimeout> | null = null;
      let didRunNext = false;
      const safeRunNext = (n: number) => {
        if (!didRunNext) {
          didRunNext = true;
          runNext(n);
        }
      };

      const doStart = (): void => {
        prewarmSudo();
        const startCmd = cmd === "restart" ? "up" : cmd;
        const { proc, detachable, interactive } = runServiceCommand({
          address,
          command: startCmd,
          workspace: ws.name,
          runtime: "daemon",
          env: getSudoEnv(),
          secretEnv: preparedSecrets.get(i),
          onLine: (line) => emit({ type: "line", text: line }),
          onClose: (exitCode) => {
            if (activeProc === proc) activeProc = null;
            if (detachFired) return;
            if (detachTimer !== null) {
              clearTimeout(detachTimer);
              if (activeDetachTimer === detachTimer) activeDetachTimer = null;
              detachTimer = null;
            }
            if (exitCode !== 0) overallExit = exitCode;
            emit({
              type: "svc-done",
              address,
              exitCode,
              repoName: svcRepoName,
              subsystem: svcSubsystem,
            });
            safeRunNext(i + 1);
          },
        });

        activeProc = proc;

        if (interactive) {
          emit({
            type: "error",
            text: `${address}: requires interactive terminal — run: ${product().cli} setup ${address}`,
          });
          safeRunNext(i + 1);
          return;
        }

        if (detachable && (cmd === "up" || cmd === "restart")) {
          detachTimer = setTimeout(() => {
            detachFired = true;
            detachTimer = null;
            activeDetachTimer = null;
            try {
              proc.kill();
            } catch {
              /* empty */
            }
            emit({
              type: "svc-done",
              address,
              exitCode: 0,
              detached: true,
              repoName: svcRepoName,
              subsystem: svcSubsystem,
            });
            safeRunNext(i + 1);
          }, DETACH_WINDOW_MS);
          activeDetachTimer = detachTimer;
        }
      };

      const waitThenStart = (): void => {
        if (cmd === "up" || cmd === "restart") {
          const waitDeps = getWaitDeps(address, catalog, ws.config, ws.name);
          if (waitDeps.length > 0) {
            void (async () => {
              for (const depAddr of waitDeps) {
                if (cancelled) return;
                const depResolved = resolveService(depAddr, ws.name);
                if (!depResolved) {
                  emit({
                    type: "line",
                    text: `⚠ wait dep ${depAddr} not resolvable — skipping readiness check`,
                  });
                  continue;
                }
                emit({
                  type: "line",
                  text: `waiting for ${depAddr} to be ready…`,
                });
                const result = await waitForReady(depResolved, "local", {
                  onTick: (detail) =>
                    emit({ type: "line", text: `  ${depAddr}: ${detail}` }),
                  isCancelled: () => cancelled,
                });
                if (cancelled) return;
                if (!result.ok) {
                  emit({
                    type: "error",
                    text: `timed out waiting for ${depAddr} after ${Math.round(result.elapsedMs / 1000)}s: ${result.detail ?? "not ready"}`,
                  });
                  overallExit = 1;
                  emit({
                    type: "svc-done",
                    address,
                    exitCode: 1,
                    repoName: svcRepoName,
                    subsystem: svcSubsystem,
                  });
                  safeRunNext(i + 1);
                  return;
                }
                emit({
                  type: "line",
                  text: result.skipped
                    ? `${depAddr}: no health check configured — proceeding`
                    : `${depAddr} ready (${Math.round(result.elapsedMs / 1000)}s)`,
                });
              }
              if (cancelled) return;
              doStart();
            })();
            return;
          }
        }

        doStart();
      };

      if (!addressSet && resolved && (cmd === "up" || cmd === "down")) {
        void (async () => {
          if (cmd === "up") {
            const health = await checkServiceHealth(resolved, "local");
            if (cancelled) return;
            const claim =
              health.health === "ok"
                ? claimHealthyService(resolved, ws.name, (text) =>
                    emit({ type: "line", text }),
                  )
                : "untracked";
            if (health.health === "ok" && claim === "busy") {
              overallExit = 1;
              emit({
                type: "svc-done",
                address,
                exitCode: 1,
                repoName: svcRepoName,
                subsystem: svcSubsystem,
              });
              safeRunNext(i + 1);
              return;
            }
            if (health.health === "ok" && claim !== "conflict") {
              emit({
                type: "line",
                text:
                  `${address} already healthy — skipping up` +
                  (claim === "adopted"
                    ? " (adopted its running containers)"
                    : claim === "attached"
                      ? ` (owned by "${ws.name}" too)`
                      : ""),
              });
              emit({
                type: "svc-done",
                address,
                exitCode: 0,
                skipped: true,
                repoName: svcRepoName,
                subsystem: svcSubsystem,
              });
              safeRunNext(i + 1);
              return;
            }
          } else {
            settledDaemonRecord(resolved, ws.name, (text) =>
              emit({ type: "line", text }),
            );
            let running = hasRunningOpctlContainers(resolved);
            if (!running) {
              const h = await checkServiceHealth(resolved, "local");
              running = h.health === "ok";
            }
            if (cancelled) return;
            if (!running) {
              emit({
                type: "line",
                text: `${address} already stopped — skipping down`,
              });
              emit({
                type: "svc-done",
                address,
                exitCode: 0,
                skipped: true,
                repoName: svcRepoName,
                subsystem: svcSubsystem,
              });
              safeRunNext(i + 1);
              return;
            }
          }
          waitThenStart();
        })();
        return;
      }

      if (cmd === "restart") {
        void (async () => {
          let alreadyDown = resolved
            ? !hasRunningOpctlContainers(resolved)
            : false;
          if (alreadyDown && resolved) {
            const h = await checkServiceHealth(resolved, "local");
            if (h.health === "ok") alreadyDown = false;
          }
          if (cancelled) return;
          if (alreadyDown) {
            emit({
              type: "line",
              text: "── already stopped — starting up ──",
            });
            waitThenStart();
            return;
          }

          emit({ type: "line", text: "── restart: stopping ──" });
          prewarmSudo();
          const { proc: downProc } = runServiceCommand({
            address,
            command: "down",
            workspace: ws.name,
            env: getSudoEnv(),
            onLine: (line) => emit({ type: "line", text: line }),
            onClose: (downExit) => {
              if (activeProc === downProc) activeProc = null;
              if (cancelled) {
                try {
                  res.end();
                } catch {
                  /* empty */
                }
                return;
              }
              if (downExit !== 0) {
                overallExit = downExit;
                emit({
                  type: "error",
                  text: `${address}: down failed (exit ${downExit}) — aborting restart`,
                });
                emit({
                  type: "svc-done",
                  address,
                  exitCode: downExit,
                  repoName: svcRepoName,
                  subsystem: svcSubsystem,
                });
                safeRunNext(i + 1);
                return;
              }
              emit({ type: "line", text: "── down ✓ — starting up ──" });
              waitThenStart();
            },
          });
          activeProc = downProc;
        })();
        return;
      }

      waitThenStart();
    };

    runNext(0);
    return;
  }

  async function runManagedStep(
    address: string,
    repoName: string,
    command: string,
    emit: (o: unknown) => void,
    isCancelled: () => boolean,
  ): Promise<boolean> {
    emit = watchSudo(emit, `${repoName} ${command}`);
    emit({ type: "line", text: `  ${repoName}: ${command}…` });
    return new Promise<boolean>((resolve) => {
      let settled = false;
      let detached = false;
      const done = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        const result = runServiceCommand({
          address,
          command,
          env: getSudoEnv(),
          onLine: (line) => {
            if (!isCancelled()) emit({ type: "line", text: `    ${line}` });
          },
          onClose: (code) => {
            if (settled) return;
            if (code === 0) {
              emit({
                type: "line",
                text: detached
                  ? `  ${repoName}: ${command} started (running in background)`
                  : `  ${repoName}: ${command} ✓`,
              });
            } else {
              emit({
                type: "line",
                text: `  ${repoName}: ${command} failed (exit ${code})`,
              });
            }
            done(code === 0);
          },
        });
        detached = result.detachable;
        if (result.detachable) {
          setTimeout(() => {
            if (settled) return;
            try {
              result.proc.kill();
            } catch {
              /* empty */
            }
            emit({
              type: "line",
              text: `  ${repoName}: ${command} started (detached — output continues in the service log)`,
            });
            done(true);
          }, DETACH_WINDOW_MS);
        }
      } catch (e) {
        emit({
          type: "line",
          text: `  ${repoName}: ${command} error — ${(e as Error).message}`,
        });
        done(false);
      }
    });
  }

  if (pathname === "/api/workspace/sync") {
    if (!readMethodOnly(req, res, ["POST"])) return;
    const syncWhy = agentFocusRefusal(
      req,
      getActiveWorkspace()?.name,
      "this syncs",
    );
    if (syncWhy)
      return sendJson(
        res,
        { ok: false, code: "agent_forbidden", error: syncWhy },
        403,
      );
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    let cancelled = false;
    req.on("close", () => {
      cancelled = true;
    });

    const emit = (obj: unknown): void => {
      if (cancelled) return;
      try {
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
      } catch {
        cancelled = true;
      }
    };

    const ws = getActiveWorkspace();
    if (!ws) {
      emit({ type: "error", text: "No active project" });
      emit({ type: "done" });
      res.end();
      return;
    }

    const catalog = readCatalog();
    const services = listWorkspaceServices(ws.config, catalog, ws.name);
    const onlyRepo = url.searchParams.get("repo");
    const { targets, refused } = selectSyncTargets(services, {
      onlyRepo,
      devManaged: devManagedPaths(readWorkspacesFile()),
    });
    for (const r of refused)
      emit({
        type: "line",
        text: `  ${r.repoName}: not synced — ${r.reason}`,
      });
    recordAction(
      auditActorOf(req),
      {
        verb: "sync",
        detail: `${ws.name}${onlyRepo ? ` · repo=${onlyRepo}` : ""} · ${targets.length} managed repo(s)`,
      },
      principalOf(req),
    );

    if (targets.length === 0) {
      emit({
        type: "line",
        text: onlyRepo
          ? `No managed repo named "${onlyRepo}" in this project — nothing to sync.`
          : "No managed services to sync.",
      });
      emit({ type: "done" });
      res.end();
      return;
    }

    emit({
      type: "line",
      text: onlyRepo
        ? `Checking ${onlyRepo} for updates…\n`
        : `Checking ${targets.length} managed repo(s) for updates…\n`,
    });

    const providerRepos = serviceEnvProviderRepos();

    for (const svc of targets) {
      if (cancelled) break;
      emit({ type: "line", text: `  ${svc.repoName}  checking…` });
      const pendingMarker = path.join(
        svc.repoPath,
        `.${product().name}-setup-pending`,
      );
      const chainPending = fs.existsSync(pendingMarker);
      const cloneExists = fs.existsSync(svc.repoPath);
      let behind = 0;
      if (cloneExists) {
        const chk = await checkManagedCloneBehind(
          svc.repoPath,
          () => cancelled,
        );
        if (cancelled || chk.cancelled) break;
        if (chk.behind === -1) {
          emit({
            type: "line",
            text: `  ${svc.repoName}: no upstream — skipping`,
          });
          continue;
        }
        behind = chk.behind;
        if (behind === 0 && !chainPending) {
          emit({ type: "line", text: `  ${svc.repoName}: up to date ✓` });
          continue;
        }
      }

      emit({
        type: "line",
        text: !cloneExists
          ? `  ${svc.repoName}: not cloned yet — bootstrapping (down → clone → setup)`
          : behind > 0
            ? `  ${svc.repoName}: ${behind} commit(s) behind — down → pull → setup`
            : `  ${svc.repoName}: up to date, but a previous sync did not finish — resuming setup`,
      });
      if (cloneExists) {
        try {
          fs.writeFileSync(pendingMarker, `${new Date().toISOString()}\n`);
        } catch {
          /* empty */
        }
      }
      prewarmSudo();

      const downOk = await runManagedStep(
        svc.repoName,
        svc.repoName,
        "down",
        emit,
        () => cancelled,
      );
      if (cancelled) break;
      if (!downOk) {
        emit({
          type: "line",
          text: `  ${svc.repoName}: down failed — leaving this repo untouched (sync again to retry)`,
        });
        continue;
      }

      if (!cloneExists) {
        const ghSlug = resolveRepoCloneSource(svc.repoName, readCatalog(), () =>
          githubOrgFor(ws.name),
        );
        const entry = readCatalog()[svc.repoName];
        if (needsGhRepair(entry, ghSlug)) {
          upsertCatalogEntry(svc.repoName, { ...entry, gh: ghSlug });
        }
        const branch = (svc as { branch?: string | null }).branch ?? "main";
        emit({
          type: "line",
          text: `  ${svc.repoName}: cloning ${redactRemote(ghSlug)} (${branch})…`,
        });
        try {
          ensureManagedServiceClone(svc.repoName, ghSlug, branch, false);
        } catch (e) {
          emit({
            type: "line",
            text: `  ${svc.repoName}: clone failed — ${(e as Error).message}`,
          });
          continue;
        }
        emit({ type: "line", text: `  ${svc.repoName}: clone ✓` });

        const seeded = seedSecretsFromSibling(svc.repoName, svc.repoPath);
        if (seeded) {
          emit({
            type: "line",
            text: `  ${svc.repoName}: filled ${seeded.filled.length} local secret(s) from ${seeded.donorPath} — ${seeded.filled.join(", ")}`,
          });
        }
        try {
          fs.writeFileSync(pendingMarker, `${new Date().toISOString()}\n`);
        } catch {
          /* empty */
        }
      }

      if (cloneExists && behind > 0) {
        const result = await pullManagedClone(
          svc.repoPath,
          behind,
          () => cancelled,
        );
        if (cancelled || result.cancelled) break;
        if (!result.pulled) {
          emit({
            type: "line",
            text: `  ${svc.repoName}: pull failed — ${result.error ?? "unknown"}; left stopped and unchanged`,
          });
          continue;
        }
        emit({
          type: "line",
          text: `  ${svc.repoName}: pulled ${result.behind} commit(s) ✓`,
        });
      }

      emit({
        type: "line",
        text: `  ${svc.repoName}: running setup (non-interactive — prompts auto-answered "n"; use \`${product().cli} setup ${svc.repoName}\` for interactive control)`,
      });
      const setupRes = await runSetupHidden(svc.repoPath, (line) => {
        if (!cancelled) emit({ type: "line", text: `    ${line}` });
      });
      if (cancelled) break;
      if (setupRes.stalledPrompt) {
        emit({
          type: "line",
          text: `  ${svc.repoName}: setup stalled on a prompt (${setupRes.stalledPrompt}) and was killed — run \`${product().cli} setup ${svc.repoName}\` interactively`,
        });
      }
      if (setupRes.code !== 0) {
        emit({
          type: "line",
          text: `  ${svc.repoName}: setup failed (exit ${setupRes.code}) — leaving stopped; sync again to retry`,
        });
        if (providerRepos.has(svc.repoName)) {
          emit({
            type: "line",
            text: `  ${svc.repoName}: other services read shared config from this repo — stopping the sync here rather than starting them against a half-configured dependency`,
          });
          break;
        }
        continue;
      }
      emit({ type: "line", text: `  ${svc.repoName}: setup ✓` });

      try {
        fs.unlinkSync(pendingMarker);
      } catch {
        /* empty */
      }
      emit({
        type: "line",
        text: `  ${svc.repoName}: synced ✓ — not started (use ▶ up on the card when you're ready)`,
      });
    }

    emit({ type: "done" });
    res.end();
    return;
  }
}
