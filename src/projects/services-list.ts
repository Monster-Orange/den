import { execFile } from "child_process";
import * as fs from "fs";
import type { Environment } from "../shared/types/index.js";
import { discoverRepos } from "../gate/pillars/smoke/discover.js";
import { readCatalog } from "./environment-manager/catalog.js";
import {
  listWorkspaceServices,
  noAutostartRepos,
  readWorkspacesFile,
  resolveDepAddress,
} from "./environment-manager/workspaces.js";
import { graphOrder } from "./graph-order.js";
import { scopeView } from "./environment-manager/scope.js";
import type { WorkspaceConfig } from "../shared/types/index.js";
import {
  listDaemons,
  resolveService,
} from "./environment-manager/service-runner.js";
import { loadManifest } from "./manifest/read-manifest.js";
import { servicePlacement } from "./manifest/placement.js";
import { depService } from "./manifest/deps.js";
import { hasRuntime, repoKind, runsNothing } from "./repo-kind.js";
import { readDenConfig } from "../shared/den-config.js";
import { GIT_REMOTE_TIMEOUT_MS } from "../shared/constants.js";
import { effectiveLocalCommands } from "./stacks/manifest-commands.js";
import { stackRepoPath, stacksOf } from "./stacks/targets.js";
import { resolveUpTargets } from "./environment-manager/up-targets.js";

export function currentBranch(repoPath: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["rev-parse", "--abbrev-ref", "HEAD"],
      { cwd: repoPath, encoding: "utf-8", timeout: GIT_REMOTE_TIMEOUT_MS },
      (err, stdout) => resolve(err ? null : stdout.trim()),
    );
  });
}

function configStackRows(
  env: Environment,
  inView: { name: string; config: WorkspaceConfig }[],
  seen: Set<string>,
  listed: readonly { repo: string }[],
  daemonOwners: Map<string, string[]>,
) {
  const listedRepos = new Set(listed.map((e) => e.repo));
  return inView.flatMap((ws) =>
    stacksOf(ws.name)
      .filter((s) => !s.repoPath && !seen.has(s.name) && !!seen.add(s.name))
      .filter((s) => !listedRepos.has(s.repo) || !!ws.config.services[s.repo])
      .map((s) => ({
        repo: s.name,
        service: s.name,
        address: s.name,
        repoPath: stackRepoPath(s),
        commands:
          env === "local" && fs.existsSync(stackRepoPath(s))
            ? ["up", "down", "restart"]
            : [],
        logs: null,
        mode: "dev-managed" as const,
        branch: null as string | null,
        fromCatalog: false,
        isEntrypoint: true,
        autostart: true,
        owners: daemonOwners.get(s.name) ?? [],
        inWorkspaces: [ws.name],
        deps: [] as string[],
        cloned: fs.existsSync(stackRepoPath(s)),
        manifestLayers: [],
      })),
  );
}

function downAdder(env: Environment) {
  return (cmds: string[]): string[] => {
    if (env !== "local") return cmds;
    const out = [...cmds];
    if (!out.includes("down")) out.push("down");
    if (!out.includes("restart") && out.includes("up")) out.push("restart");
    return out;
  };
}

export async function buildServicesList(
  env: Environment,
  wsOverride: string | null,
) {
  const withDown = downAdder(env);

  const legacyRepos = discoverRepos();
  const legacyEntries = legacyRepos.flatMap((repo) => {
    const manifestLayers = loadManifest(repo.repoPath).layers;
    return Object.entries(repo.manifest.services ?? {}).map(
      ([svcName, svc]) => ({
        repo: repo.repoName,
        service: svcName,
        address: `${repo.repoName}/${svcName}`,
        repoPath: repo.repoPath,
        commands: withDown(Object.keys(svc.commands?.[env] ?? {})),
        logs: svc.logs?.[env] ?? null,
        mode: "dev-managed" as const,
        branch: null as string | null,
        fromCatalog: false,
        isEntrypoint: repo.manifest.entrypoint === svcName,
        autostart: true,
        deps: (svc.depends_on ?? []).map(depService),
        cloned: true,
        manifestLayers,
        ...servicePlacement(repo.manifest, svcName, env),
      }),
    );
  });

  const catalog = readCatalog();
  const wsFile = wsOverride ? readWorkspacesFile() : null;
  const inView: { name: string; config: WorkspaceConfig }[] = wsOverride
    ? wsFile?.workspaces[wsOverride]
      ? [{ name: wsOverride, config: wsFile.workspaces[wsOverride] }]
      : []
    : scopeView().workspaces.filter((w) => w.config);
  const ownersOf = new Map<string, string[]>();
  for (const w of inView)
    for (const r of listWorkspaceServices(w.config, catalog, w.name)) {
      const o = ownersOf.get(r.address) ?? [];
      if (!o.includes(w.name)) ownersOf.set(r.address, [...o, w.name]);
    }
  const seen = new Set<string>();

  const branches = new Map<string, Promise<string | null>>();
  const branchOf = (repoPath: string): Promise<string | null> => {
    let p = branches.get(repoPath);
    if (!p) branches.set(repoPath, (p = currentBranch(repoPath)));
    return p;
  };

  const noAutostartBy = new Map(
    inView.map((w) => [w.name, noAutostartRepos(w.config, catalog)] as const),
  );
  const daemonOwners = new Map(
    listDaemons().map((d) => [d.address, d.workspaces ?? []] as const),
  );
  const upTargetsBy = new Map<string, string[]>();
  const upTargetsOf = (ws: string, repo: string): string[] => {
    const key = `${ws}\0${repo}`;
    let t = upTargetsBy.get(key);
    if (!t) {
      try {
        const up = resolveUpTargets([repo], ws, {
          targets: new Set([repo]),
        });
        t = up.skippedNoUp.includes(repo)
          ? []
          : up.order.map((a) => {
              const r = resolveService(a, ws);
              return r ? `${r.repoName}/${r.subsystem}` : a;
            });
      } catch {
        t = [];
      }
      upTargetsBy.set(key, t);
    }
    return t;
  };

  const pendingBranches: Promise<void>[] = [];
  const catalogEntries = inView.flatMap((ws) => {
    const noAutostart = noAutostartBy.get(ws.name) ?? new Set<string>();
    return (
      listWorkspaceServices(ws.config, catalog, ws.name)
        .filter((r) => hasRuntime(repoKind(r.repoPath)))
        .filter((r) => !seen.has(r.address) && !!seen.add(r.address))
        .flatMap((resolved) => {
          const inWorkspaces = ownersOf.get(resolved.address) ?? [ws.name];
          const { manifest, layers: manifestLayers } = loadManifest(
            resolved.repoPath,
          );
          const svc = manifest?.services?.[resolved.subsystem];
          if (!manifest || !svc) {
            return [
              {
                repo: resolved.repoName,
                service: resolved.subsystem,
                address: resolved.address,
                repoPath: resolved.repoPath,
                commands: [] as string[],
                logs: null,
                mode: resolved.mode,
                branch: resolved.branch as string | null,
                fromCatalog: true,
                isEntrypoint: false,
                autostart: !noAutostart.has(resolved.repoName),
                owners: daemonOwners.get(resolved.address) ?? [],
                inWorkspaces,
                deps: [] as string[],
                cloned: fs.existsSync(resolved.repoPath),
                manifestLayers,
                ...(runsNothing(manifest) ? { runsNothing: true } : {}),
                ...servicePlacement(null, resolved.subsystem, env),
              },
            ];
          }
          const entry = {
            repo: resolved.repoName,
            service: resolved.subsystem,
            address: resolved.address,
            repoPath: resolved.repoPath,
            commands: withDown(
              Object.keys(
                env === "local"
                  ? effectiveLocalCommands(
                      manifest,
                      resolved.subsystem,
                      resolved.repoName,
                      ws.name,
                    )
                  : (svc.commands?.[env] ?? {}),
              ),
            ),
            ...(env === "local"
              ? { upTargets: upTargetsOf(ws.name, resolved.repoName) }
              : {}),
            logs: svc.logs?.[env] ?? null,
            mode: resolved.mode,
            branch: resolved.branch as string | null,
            fromCatalog: true,
            isEntrypoint: manifest.entrypoint === resolved.subsystem,
            autostart: !noAutostart.has(resolved.repoName),
            owners: daemonOwners.get(resolved.address) ?? [],
            inWorkspaces,
            deps: (svc.depends_on ?? []).map((d) =>
              resolveDepAddress(depService(d), catalog, ws.config, ws.name),
            ),
            cloned: true,
            manifestLayers,
            ...servicePlacement(manifest, resolved.subsystem, env),
          };
          if (entry.branch == null)
            pendingBranches.push(
              branchOf(resolved.repoPath).then((b) => {
                entry.branch = b;
              }),
            );
          return [entry];
        })
    );
  });

  const catalogRepos = new Set(Object.keys(catalog));
  const wsServiceKeys = inView.length
    ? new Set(inView.flatMap((w) => Object.keys(w.config.services)))
    : null;
  const merged = [
    ...legacyEntries.filter((e) => {
      if (catalogRepos.has(e.repo)) return false;
      if (wsServiceKeys && !wsServiceKeys.has(e.repo)) return false;
      return true;
    }),
    ...catalogEntries,
    ...configStackRows(env, inView, seen, catalogEntries, daemonOwners),
  ];

  const order: string[] = [];
  for (const w of inView.length ? inView : [null])
    for (const repo of graphOrder(w?.name))
      if (!order.includes(repo)) order.push(repo);
  const graphRank = new Map(order.map((repo, i) => [repo, i]));
  const infraRepo = readDenConfig()?.graph?.infra?.repo ?? null;
  await Promise.all(pendingBranches);
  return merged.map((e) => ({
    ...e,
    graphRank: graphRank.get(e.repo) ?? Number.MAX_SAFE_INTEGER,
    infra: infraRepo !== null && e.repo === infraRepo,
  }));
}

export type ServicesList = Awaited<ReturnType<typeof buildServicesList>>;
