import * as http from "http";
import { readEdgeConfig } from "../edge/config.js";
import {
  edgeStatus,
  withHttpsServing,
  type EdgeStatus,
} from "../edge/status.js";
import { getWorkspaceByName } from "./environment-manager/workspaces.js";
import {
  emptyStacksExamples,
  emptyStacksReason,
  loadStackContext,
  resolveStackWorkspaces,
  stackStatuses,
  type StackStatus,
} from "./stacks/status.js";
import { readStacks } from "./stacks/config.js";
import { send400, sendJson } from "../ui/server/http-helpers.js";
import { recentActions, type AuditEntry } from "../logs-audit/audit.js";
import { WORKSPACE_NAME_RE } from "../sign-in/agent-actor.js";

export interface SecurityPlanArgs {
  env: string;
  mode: string;
  service?: string;
}

export interface SecurityPlanResult {
  exitCode: number;
  log: string[];
  errors: string[];
}

export interface ReadonlyRouteDeps {
  workspaceExists: (name: string) => boolean;
  stacks: (opts: { workspace: string | null; health: boolean }) => {
    workspace: string;
    stackWorkspace: string;
    stacks: StackStatus[];
    why?: string;
  };
  edge: () => EdgeStatus | Promise<EdgeStatus>;
  edgeConfig: () => void;
  actions: () => AuditEntry[];
  securityPlan: (args: SecurityPlanArgs) => Promise<SecurityPlanResult>;
}

function emptyStacksWhy(workspace: string): string {
  const workspaceExists = !!getWorkspaceByName(workspace);
  const reason = emptyStacksReason({
    workspace,
    workspaceExists,
    configStacks: Object.keys(readStacks(undefined, { manifests: false }))
      .length,
  });
  return workspaceExists ? `${reason}. ${emptyStacksExamples()}` : reason;
}

export const defaultReadonlyRouteDeps: ReadonlyRouteDeps = {
  workspaceExists: (name) => !!getWorkspaceByName(name),
  stacks: ({ workspace, health }) => {
    const ws = resolveStackWorkspaces(workspace);
    const ctx = loadStackContext(ws.denWorkspace);
    const stacks = stackStatuses(ctx, { health });
    return {
      workspace: ws.denWorkspace,
      stackWorkspace: ws.stackWorkspace,
      stacks,
      ...(stacks.length
        ? {}
        : {
            why: emptyStacksWhy(ws.denWorkspace),
          }),
    };
  },
  edge: () => {
    const cfg = readEdgeConfig();
    return withHttpsServing(edgeStatus(cfg), cfg);
  },
  edgeConfig: () => void readEdgeConfig(),
  actions: recentActions,
  securityPlan: async ({ env, mode, service }) => {
    const { runSecurityCli, defaultEntrypointDeps } =
      await import("../gate/pillars/security/run.js");
    const log: string[] = [];
    const errors: string[] = [];
    const argv = [`--env=${env}`, `--mode=${mode}`, "--dry-run"];
    if (service) argv.push(`--service=${service}`);
    const exitCode = await runSecurityCli(argv, {
      ...defaultEntrypointDeps(),
      log: (m) => log.push(m),
      logError: (m) => errors.push(m),
    });
    return { exitCode, log, errors };
  },
};

const SAFE_NAME = /^[A-Za-z0-9._/-]{1,128}$/;

export function activityFor(
  entries: AuditEntry[],
  target: { address?: string; repo?: string },
): AuditEntry[] {
  const ws = workspaceAddress(target.address);
  if (ws !== null)
    return entries
      .filter(
        (e) =>
          e.targetWorkspace !== undefined &&
          (e.targetWorkspace === ws || e.workspace === ws),
      )
      .reverse();
  const repoLevel = (e: AuditEntry, repo: string): boolean =>
    e.verb === "exec" && e.detail.startsWith(repo + " ");
  const named = (e: AuditEntry, hit: (a: string) => boolean): boolean =>
    (e.addresses ?? []).some(hit);
  const matches = (e: AuditEntry): boolean => {
    if (target.address) {
      const address = target.address;
      const repo = address.split("/")[0];
      return (
        (e.verb === "exec" && e.detail.startsWith(address + " ")) ||
        repoLevel(e, repo) ||
        named(e, (a) => a === address || a === repo)
      );
    }
    const repo = target.repo ?? "";
    if (named(e, (a) => a === repo || a.startsWith(repo + "/"))) return true;
    if (e.verb === "exec")
      return e.detail.startsWith(repo + "/") || repoLevel(e, repo);
    if (e.verb === "sync") return e.detail.split(" ").includes(`repo=${repo}`);
    return false;
  };
  return entries.filter(matches).reverse();
}
const MODES = ["baseline", "api", "full", "all"];

function workspaceAddress(address: string | undefined): string | null {
  const m = /^workspace:(.*)$/.exec(address ?? "");
  return m && WORKSPACE_NAME_RE.test(m[1]) ? m[1] : null;
}

export async function handleReadonlyRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  url: URL,
  deps: ReadonlyRouteDeps = defaultReadonlyRouteDeps,
): Promise<boolean> {
  if (
    pathname !== "/api/stacks" &&
    pathname !== "/api/edge" &&
    pathname !== "/api/activity" &&
    pathname !== "/api/security/plan"
  )
    return false;
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" });
    res.end("read-only");
    return true;
  }

  if (pathname === "/api/stacks") {
    const workspace = url.searchParams.get("workspace") || null;
    if (workspace && !deps.workspaceExists(workspace)) {
      send400(res, `unknown project "${workspace}"`);
      return true;
    }
    try {
      sendJson(
        res,
        deps.stacks({
          workspace,
          health: url.searchParams.get("health") !== "0",
        }),
      );
    } catch (e) {
      sendJson(res, { error: (e as Error).message }, 500);
    }
    return true;
  }

  if (pathname === "/api/edge") {
    try {
      if (url.searchParams.get("probe") === "1") {
        deps.edgeConfig();
        sendJson(res, { configured: true });
        return true;
      }
      sendJson(res, { configured: true, ...(await deps.edge()) });
    } catch (e) {
      sendJson(res, { configured: false, error: (e as Error).message });
    }
    return true;
  }

  if (pathname === "/api/activity") {
    const address = url.searchParams.get("address") ?? undefined;
    const repo = url.searchParams.get("repo") ?? undefined;
    const name = address ?? repo;
    if (
      !name ||
      (!SAFE_NAME.test(name) && workspaceAddress(address) === null)
    ) {
      send400(res, "address or repo is required");
      return true;
    }
    sendJson(res, { entries: activityFor(deps.actions(), { address, repo }) });
    return true;
  }

  const env = url.searchParams.get("env") ?? "";
  const mode = url.searchParams.get("mode") ?? "baseline";
  const service = url.searchParams.get("service") ?? undefined;
  if (!SAFE_NAME.test(env)) {
    send400(res, "env is required");
    return true;
  }
  if (!MODES.includes(mode)) {
    send400(res, `mode must be one of ${MODES.join(", ")}`);
    return true;
  }
  if (service !== undefined && !SAFE_NAME.test(service)) {
    send400(res, "invalid service");
    return true;
  }
  try {
    const plan = await deps.securityPlan({
      env,
      mode,
      ...(service ? { service } : {}),
    });
    sendJson(res, { ok: plan.exitCode === 0, ...plan });
  } catch (e) {
    sendJson(
      res,
      { ok: false, exitCode: 1, log: [], errors: [(e as Error).message] },
      500,
    );
  }
  return true;
}
