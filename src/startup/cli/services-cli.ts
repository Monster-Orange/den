import {
  canonicalServiceAddress,
  resolveService,
  type ServiceCommandPreview,
  previewServiceCommand,
  previewUpSettle,
  previewServiceSecretEnv,
  resolveServiceRuntime,
  claimHealthyService,
  prepareServiceSecretEnv,
  runServiceCommand,
  type DownOutcome,
  getWorkspaceServices,
  daemonsOutsideWorkspaces,
} from "../../projects/environment-manager/service-runner.js";
import { DenCliWorkspace } from "./workspace-cli.js";
import {
  getFocusedWorkspaceName,
  getActiveWorkspace,
  parseAddress,
  noAutostartRepos,
} from "../../projects/environment-manager/workspaces.js";
import chalk from "chalk";
import {
  placementRefusal,
  servicePlacement,
} from "../../projects/manifest/placement.js";
import { readManifest } from "../../projects/manifest/read-manifest.js";
import { isProductionEnv, readDenConfig } from "../../shared/den-config.js";
import { readCatalog } from "../../projects/environment-manager/catalog.js";
import {
  resolveStartupOrder,
  getWaitDeps,
} from "../../projects/environment-manager/dag.js";
import { isNamedTarget } from "../../projects/named-target.js";
import { product } from "../../shared/product.js";
import { checkServiceHealth } from "../../projects/environment-manager/health.js";
import { printNotice, isNotice } from "../../shared/cli/notice.js";
import { spinner as ora } from "../../shared/cli/spinner.js";
import { waitForReady } from "../../projects/environment-manager/readiness.js";
import {
  resolveInvocationTarget,
  findInvocationRepoRoot,
} from "../../projects/invocation-target.js";
import * as nodePath from "path";
import { loadAliasResolver } from "../../projects/environment-manager/derivation/load-alias.js";
import {
  renderClonePlan,
  workspaceClonePlan,
} from "../../projects/clone-plan.js";
import {
  type NodePlan,
  buildUpPlan,
} from "../../projects/environment-manager/up-plan.js";
import { deriveGraph } from "../../projects/environment-manager/derivation/derive-graph.js";
import {
  deriveStartTargets,
  hardDepsOf,
  orderForUp,
} from "../../projects/environment-manager/derivation/derived-up.js";
import { preflightSecrets } from "../../secrets/secrets-preflight-cli.js";
import {
  repoOfAddress,
  type UpTargets,
  resolveUpTargets,
} from "../../projects/environment-manager/up-targets.js";
import type { DerivedGraph } from "../../projects/environment-manager/derivation/types.js";
import { noRuntimeReason, repoHasRuntime } from "../../projects/repo-kind.js";
import { noun } from "../../shared/plural.js";
import {
  takeAppFlag,
  focusedAppRepos,
} from "../../apps/applications-command.js";
import * as fs from "fs";
import { getDistRoot } from "../../shared/paths.js";
import {
  quietStdout,
  ExitRequested,
  printJson,
} from "../../shared/cli/json-out.js";
import { upNeedsTarget } from "../../projects/up-args.js";

export function canonicalTargets(args: string[], limit = Infinity): string[] {
  let seen = 0;
  return args.map((a) =>
    a.startsWith("-") || seen++ >= limit ? a : canonicalServiceAddress(a),
  );
}

function severalNames(args: string[]): boolean {
  return args.filter((a) => !a.startsWith("-")).length > 1;
}

interface UpReport {
  started: string[];
  failed: string[];
  alreadyRunning: string[];
  skipped: string[];
  noRuntime: { repo: string; why: string }[];
}

export class DenCliServices extends DenCliWorkspace {
  private upReport: UpReport | null = null;
  protected upActivated: string | null = null;

  protected async runServicesCommand(
    addresses: string[],
    command: string,
    plan?: {
      order: string[];
      waitDepsFor?: (address: string) => string[];
      failFast?: boolean;
      skipHealthyAll?: boolean;
    },
    opts?: {
      force?: boolean;
      named?: readonly string[];
      dryRun?: boolean;
      plan?: boolean;
    },
  ): Promise<void> {
    const DETACH_WINDOW_MS = 4000;
    const workspace =
      process.env.DEN_WORKSPACE_OVERRIDE ??
      getFocusedWorkspaceName() ??
      undefined;
    const force = opts?.force ?? false;
    if (!plan) {
      const none = this.noRuntimeRepos(workspace ? [workspace] : undefined);
      const repoOf = (a: string) => a.split("/")[0];
      const idle = addresses.filter((a) => none.has(repoOf(a)));
      if (idle.length > 0) {
        console.log(
          chalk.gray(
            `  Nothing to ${command} (no runtime of their own): ${idle.map((a) => `${a} (${none.get(repoOf(a))})`).join(", ")}`,
          ),
        );
        if (command === "up")
          for (const a of idle)
            this.upReport?.noRuntime.push({
              repo: a,
              why: none.get(repoOf(a))!,
            });
        addresses = addresses.filter((a) => !none.has(repoOf(a)));
        if (addresses.length === 0) return;
      }
    }
    const remoteRefusal = (address: string): string | null => {
      const placed = resolveService(address, workspace);
      return placed
        ? placementRefusal(
            address,
            servicePlacement(
              readManifest(placed.repoPath),
              placed.subsystem,
              "local",
            ),
            (e) => isProductionEnv(e),
            command,
          )
        : null;
    };

    let ordered = addresses;
    if (plan) {
      ordered = plan.order;
    } else {
      try {
        const catalog = readCatalog();
        const ws = getActiveWorkspace();
        const startupOrder = ws
          ? resolveStartupOrder(addresses, catalog, ws.config, ws.name)
          : addresses;
        const namedOnly = (): string[] => {
          const kept = startupOrder.filter((a) => addresses.includes(a));
          return [...kept, ...addresses.filter((a) => !kept.includes(a))];
        };
        if (command === "down") {
          ordered = namedOnly().reverse();
        } else if (command !== "up") {
          ordered = namedOnly();
        } else {
          ordered = startupOrder;
          if (ordered.length > addresses.length) {
            const added = ordered.filter((a) => !addresses.includes(a));
            console.log(
              chalk.gray(`\n  Including dependencies: ${added.join(", ")}\n`),
            );
          }
        }
      } catch (e: unknown) {
        console.log(chalk.red(`\n  ⚠ ${(e as Error).message}\n`));
        return;
      }
    }

    if (opts?.dryRun) {
      const previews = ordered.map((a): ServiceCommandPreview => {
        const remote = remoteRefusal(a);
        if (!remote) {
          const p = previewServiceCommand(a, command, workspace);
          return (
            (command === "up" && p.kind === "run"
              ? previewUpSettle(a, workspace)
              : null) ?? p
          );
        }
        return isNamedTarget(a, opts?.named ?? [])
          ? { kind: "error", address: a, note: remote }
          : {
              kind: "nothing",
              address: a,
              note: `${a} (remote, skipped): ${remote}`,
            };
      });
      const doing =
        { up: "starting", down: "stopping", restart: "restarting" }[command] ??
        `running "${command}" on`;
      const runs = previews
        .filter((p) => p.kind === "run" || p.kind === "via-repo")
        .map((p) => p.address);
      console.log(
        chalk.cyan(
          `\n  Would ${command}: ${[...new Set(runs)].join(" → ") || "(nothing)"}`,
        ),
      );
      for (const p of previews) {
        if (p.kind !== "error" && p.note)
          console.log(chalk.gray(`  ${p.note}`));
        if (p.kind === "error") console.log(chalk.red(`  ✗ ${p.note}`));
      }
      for (const a of new Set(runs)) {
        const sec = previewServiceSecretEnv(a, command, workspace);
        if (!sec) continue;
        const parts = [
          ...(sec.service.length ? [sec.service.join(", ")] : []),
          ...(sec.compose.length ? [`compose: ${sec.compose.join(", ")}`] : []),
        ];
        console.log(
          chalk.gray(
            `  ${sec.address}: would inject secret_env ${parts.join("; ")} (names only; not resolved in a dry run)`,
          ),
        );
      }
      if (previews.some((p) => p.kind === "error")) process.exitCode = 1;
      if (opts?.plan && runs.length === 0) process.exitCode = 1;
      console.log(chalk.gray(`  (--dry-run: not ${doing} anything)\n`));
      return;
    }

    const catalog = readCatalog();
    const ws = getActiveWorkspace();
    const seedAddresses = plan?.skipHealthyAll
      ? new Set<string>()
      : new Set(addresses);
    const runtime = resolveServiceRuntime(command);

    const startedThisRun: string[] = [];
    const lateFailures = new Map<string, number>();
    const printPartialState = (): void => {
      if (startedThisRun.length === 0) return;
      console.log(
        chalk.yellow(
          `  Left running from this run: ${startedThisRun.join(", ")}`,
        ),
      );
      console.log(chalk.gray(`  Stop them with: ${product().cli} down`));
    };

    for (const address of ordered) {
      if (plan?.failFast && lateFailures.size > 0) {
        const [failedAddr, code] = [...lateFailures.entries()][0];
        console.log(
          chalk.red(
            `  ✗ ${chalk.bold(failedAddr)} exited (${code}) after detaching — aborting (fail-fast).`,
          ),
        );
        printPartialState();
        return;
      }
      const remote = remoteRefusal(address);
      if (remote) {
        if (isNamedTarget(address, opts?.named ?? [])) {
          console.log(chalk.red(`  ✗ ${remote}`));
          process.exitCode = 1;
          this.upReport?.failed.push(address);
        } else {
          console.log(chalk.gray(`  • ${remote}`));
          this.upReport?.skipped.push(address);
        }
        continue;
      }
      if (command === "up" && !seedAddresses.has(address)) {
        const resolved = resolveService(address, workspace);
        if (resolved) {
          const health = await checkServiceHealth(resolved, "local");
          const claim =
            health.health === "ok" && workspace
              ? claimHealthyService(resolved, workspace, printNotice)
              : "untracked";
          if (health.health === "ok" && claim === "busy") {
            console.log(
              chalk.red(
                `  ✗ ${chalk.bold(address)} not started: its port is in use by a process ${product().cli} won't adopt`,
              ),
            );
            if (isNamedTarget(address, opts?.named ?? [])) process.exitCode = 1;
            this.upReport?.failed.push(address);
            continue;
          }
          if (health.health === "ok" && claim !== "conflict") {
            const suffix =
              claim === "adopted"
                ? " (adopted its running containers)"
                : claim === "attached"
                  ? ` (owned by "${workspace}" too)`
                  : "";
            console.log(
              chalk.gray(
                `  • ${chalk.bold(address)} already healthy — skipping dependency up${suffix}`,
              ),
            );
            if (command === "up") this.upReport?.alreadyRunning.push(address);
            continue;
          }
        }
      }

      if ((command === "up" || command === "restart") && ws) {
        const waitDeps = plan?.waitDepsFor
          ? plan.waitDepsFor(address)
          : getWaitDeps(address, catalog, ws.config, ws.name);
        let readinessFailed = false;
        for (const depAddr of waitDeps) {
          const depResolved = resolveService(depAddr);
          if (!depResolved) {
            console.log(
              chalk.yellow(
                `  ⚠ wait dep ${depAddr} not resolvable — skipping readiness check`,
              ),
            );
            continue;
          }
          const spinner = ora(
            `waiting for ${chalk.bold(depAddr)} to be ready…`,
          ).start();
          const result = await waitForReady(depResolved, "local", {
            onTick: (detail) => {
              spinner.text = `waiting for ${chalk.bold(depAddr)}: ${chalk.gray(detail)}`;
            },
          });
          if (!result.ok) {
            spinner.fail(
              `${chalk.bold(depAddr)} not ready after ${Math.round(result.elapsedMs / 1000)}s (${result.detail ?? "timeout"})`,
            );
            readinessFailed = true;
            break;
          }
          spinner.succeed(
            result.skipped
              ? `${chalk.bold(depAddr)} (no health check — proceeding)`
              : `${chalk.bold(depAddr)} ready (${Math.round(result.elapsedMs / 1000)}s)`,
          );
        }
        if (readinessFailed) {
          console.log(
            chalk.red(
              `  ✗ ${command} ${chalk.bold(address)} — blocked on readiness`,
            ),
          );
          if (plan?.failFast) {
            console.log(
              chalk.red(
                `  Aborting (fail-fast): a dependency did not become ready.`,
              ),
            );
            printPartialState();
            return;
          }
          continue;
        }
      }

      const secrets = await prepareServiceSecretEnv(
        address,
        command,
        workspace,
      );

      const started = await new Promise<boolean>((resolve) => {
        if (!secrets.ok) {
          console.log(chalk.red(`  ✗ ${command} ${chalk.bold(address)}`));
          for (const l of secrets.message.split("\n"))
            console.log(chalk.gray(`      ${l}`));
          resolve(false);
          return;
        }
        const spinner = ora(`${command} ${chalk.bold(address)}...`).start();
        let detachTimer: ReturnType<typeof setTimeout> | null = null;
        let settled = false;
        const lastLines: string[] = [];
        let result: ReturnType<typeof runServiceCommand> | null = null;
        let detachable = false;
        let interactive = false;
        let downOutcome: DownOutcome | null = null;

        const settleFromClose = (exitCode: number): void => {
          if (settled) return;
          settled = true;
          if (detachTimer) clearTimeout(detachTimer);
          if (interactive) {
            if (exitCode === 0) {
              console.log(chalk.green(`  ✓ ${command} ${chalk.bold(address)}`));
            } else {
              console.log(
                chalk.red(
                  `  ✗ ${command} ${chalk.bold(address)} (exit ${exitCode})`,
                ),
              );
            }
          } else if (exitCode === 0 && downOutcome === "nothing-recorded") {
            spinner.info(
              `${command} ${chalk.bold(address)} ${chalk.gray("(nothing to stop)")}`,
            );
          } else if (exitCode === 0 && downOutcome === "unstoppable") {
            spinner.warn(
              `${command} ${chalk.bold(address)} ${chalk.yellow("(could not stop it)")}`,
            );
            for (const l of lastLines) {
              console.log(chalk.gray(`      ${l}`));
            }
          } else if (exitCode === 0) {
            spinner.succeed(`${command} ${chalk.bold(address)}`);
          } else {
            spinner.fail(
              `${command} ${chalk.bold(address)} (exit ${exitCode})`,
            );
            for (const l of lastLines) {
              console.log(chalk.gray(`      ${l}`));
            }
          }
          resolve(exitCode === 0);
        };

        const settleAsBackground = (): void => {
          if (settled) return;
          settled = true;

          const kill = (
            result?.proc as
              | { kill?: (signal?: NodeJS.Signals) => boolean }
              | undefined
          )?.kill;
          try {
            kill?.call(result?.proc, "SIGTERM");
          } catch {
            /* empty */
          }

          const lateExit = lateFailures.get(address);
          if (lateExit !== undefined) {
            spinner.fail(
              `${command} ${chalk.bold(address)} (service exited ${lateExit} during startup)`,
            );
            resolve(false);
            return;
          }
          spinner.succeed(
            `${command} ${chalk.bold(address)} ${chalk.gray("(running in background)")}`,
          );
          resolve(true);
        };

        result = runServiceCommand({
          address,
          command,
          runtime,
          workspace,
          force: command === "down" ? force : false,
          explicit: isNamedTarget(address, opts?.named ?? []),
          onDownOutcome: (outcome) => {
            downOutcome = outcome;
          },
          secretEnv: secrets.secretEnv,
          onLine: (line) => {
            if (isNotice(line)) {
              spinner.clear();
              printNotice(line);
              if (spinner.isSpinning) spinner.render();
            }
            spinner.text = `${command} ${chalk.bold(address)}: ${chalk.gray(line.slice(0, 80))}`;
            const trimmed = line.trim();
            if (trimmed) {
              lastLines.push(trimmed.slice(0, 160));
              if (lastLines.length > 3) lastLines.shift();
            }
          },
          onClose: (exitCode) => {
            settleFromClose(exitCode);
          },
          onServiceExit: (exitCode) => {
            if (exitCode !== 0 && (command === "up" || command === "restart")) {
              lateFailures.set(address, exitCode);
            }
          },
        });
        if (settled) return;

        detachable = result.detachable;
        interactive = result.interactive;

        if (interactive) {
          spinner.stop();
          console.log(
            chalk.cyan(
              `\n  ↳ Interactive setup for ${chalk.bold(address)} — follow the prompts below:`,
            ),
          );
          console.log(chalk.gray("  " + "─".repeat(60)));
          return;
        }

        if (detachable && (command === "up" || command === "restart")) {
          detachTimer = setTimeout(settleAsBackground, DETACH_WINDOW_MS);
        }
      });

      if (!started) process.exitCode = 1;
      if (command === "up")
        this.upReport?.[started ? "started" : "failed"].push(address);
      if (plan?.failFast && !started) {
        console.log(
          chalk.red(
            `  Aborting (fail-fast): ${chalk.bold(address)} failed to start.`,
          ),
        );
        printPartialState();
        return;
      }
      if (started && (command === "up" || command === "restart")) {
        startedThisRun.push(address);
      }
    }

    if (lateFailures.size > 0) {
      for (const [addr, code] of lateFailures) {
        if (startedThisRun.includes(addr)) {
          console.log(
            chalk.yellow(
              `  ⚠ ${chalk.bold(addr)} exited (${code}) after detaching — check its log (${product().cli} web → /logs).`,
            ),
          );
        }
      }
    }
  }

  private resolveNoArgServiceTargets(
    command: "up" | "down" | "restart",
  ): string[] {
    const ws = getActiveWorkspace();
    const catalog = readCatalog();
    if (ws) {
      const invocation = resolveInvocationTarget(ws.name, ws.config, catalog);
      if (invocation) {
        console.log(chalk.cyan(`\n  Project: ${chalk.bold(ws.name)}`));
        console.log(chalk.gray(`  Invocation repo: ${invocation.repoRoot}`));
        console.log(
          chalk.gray(`  Resolved target: ${invocation.addresses.join(", ")}\n`),
        );
        return invocation.addresses;
      }
    }

    if (command === "down") {
      return getWorkspaceServices().map((s) => s.address);
    }
    return [];
  }

  private cwdSeedRepo(): string | undefined {
    const root = findInvocationRepoRoot();
    return root ? nodePath.basename(root) : undefined;
  }

  private derivedSeed(seedArg: string | undefined): string | undefined {
    const knownRepos = loadAliasResolver().knownRepos;
    const seed = seedArg ?? this.cwdSeedRepo();
    return seed && knownRepos.has(seed) ? seed : undefined;
  }

  private renderUpClonePlan(repos: readonly string[]): void {
    const ws = getActiveWorkspace();
    if (!ws) return;
    const lines = renderClonePlan(
      {
        fromBlueprint: false,
        workspaces: [workspaceClonePlan(ws.name, repos)],
      },
      product().cli,
    );
    console.log(chalk.bold("  Repos and clone URLs:\n"));
    for (const line of lines) console.log(chalk.gray(`  ${line}`.trimEnd()));
    console.log();
  }

  private renderUpPlan(nodes: NodePlan[]): void {
    const tag = (n: NodePlan): string => {
      const parts: string[] = [];
      if (n.noAutostart)
        parts.push(chalk.yellow("auto-start off, not-started"));
      if (n.interactive)
        parts.push(
          chalk.red(
            n.interactiveKind
              ? `interactive (${n.interactiveKind})`
              : "interactive",
          ),
        );
      if (!n.upCommand) parts.push(chalk.red("no up command"));
      if (parts.length === 0) parts.push(chalk.green("headless"));
      return parts.join(" ");
    };
    console.log(chalk.bold("  Plan (no changes will be made):\n"));
    for (const n of nodes) {
      const willStart = n.defaultAction === "start";
      const marker = willStart ? chalk.green("●") : chalk.yellow("○");
      console.log(`  ${marker} ${chalk.bold(n.repo)}  [${tag(n)}]`);
      console.log(
        chalk.gray(
          `      up: ${n.upCommand ?? "(none found)"}  (${n.upSource})`,
        ),
      );
      if (n.healthUrl) console.log(chalk.gray(`      health: ${n.healthUrl}`));
      if (n.interactive)
        console.log(chalk.gray(`      ⚠ ${n.interactiveReason}`));
      for (const note of n.notes) console.log(chalk.gray(`      • ${note}`));
    }
    const ask = nodes.filter((n) => n.defaultAction === "skip");
    console.log();
    console.log(
      chalk.gray(
        `  ● auto-start (headless)   ○ needs a decision (optional/interactive) — ` +
          `${ask.length} node(s): ${ask.map((n) => n.repo).join(", ") || "none"}`,
      ),
    );
    console.log(
      chalk.gray(
        `  Run '${product().cli} up' to start; outliers are prompted (CLI) / toggled (web) / skipped (CI).\n`,
      ),
    );
  }

  private async runDerivedUp(
    seed: string,
    include: boolean,
    dryRun: boolean,
    plan = false,
    pull = false,
  ): Promise<void> {
    const named = [seed];
    const full = deriveGraph({ scope: "all" });
    const derived = deriveStartTargets(full, seed, include);
    const { graph } = derived;
    const rawOrder = this.runtimeOnly(derived.order, "started");
    if (rawOrder.length === 0) {
      console.log(
        chalk.gray(
          `\n  ${chalk.bold(seed)} has no derived dependencies to start.\n`,
        ),
      );
      if (plan) process.exitCode = 1;
      return;
    }
    const noAutostartSet = this.noAutostartSet();
    const order = rawOrder.filter((n) => n === seed || !noAutostartSet.has(n));
    const skippedOff = rawOrder.filter(
      (n) => n !== seed && noAutostartSet.has(n),
    );
    console.log(
      chalk.cyan(
        `\n  Derived up for ${chalk.bold(seed)}${include ? " (including self)" : " (dependencies only)"}`,
      ),
    );
    console.log(chalk.gray(`  Order: ${order.join(" → ")}\n`));
    if (skippedOff.length > 0) {
      console.log(
        chalk.gray(
          `  Skipping (auto-start off): ${skippedOff.join(", ")} ` +
            `(toggle in the web ⋮ menu, or start explicitly with \`${product().cli} up <repo>\`)\n`,
        ),
      );
    }
    const staleOptional = (
      readDenConfig().graph as { optional?: string[] } | undefined
    )?.optional;
    if (staleOptional?.length) {
      console.log(
        chalk.gray(
          "  Note: config graph.optional is no longer used — toggle auto-start per system in the web ⋮ menu (or workspaces.yml).\n",
        ),
      );
    }
    if (plan) {
      this.renderUpPlan(
        buildUpPlan(graph, rawOrder, { noAutostart: noAutostartSet }),
      );
      this.renderUpClonePlan(rawOrder);
      return;
    }
    const targets = new Set(include ? [seed] : []);
    if (dryRun) {
      const up = this.upTargets(order, targets, graph);
      await this.runServicesCommand(
        up.order,
        "up",
        { order: up.order },
        { named, dryRun: true },
      );
      return;
    }
    preflightSecrets();
    if (pull) this.pullManagedClonesFor(order);
    const failedClones = await this.ensureManagedClonesFor(order);
    if (failedClones.length > 0) {
      console.log(
        chalk.red(
          `\n  Aborting (fail-fast): clone/setup failed for ${failedClones.join(", ")}.\n`,
        ),
      );
      return;
    }
    const up = this.upTargets(order, targets, graph);
    if (up.order.length === 0) {
      console.log(chalk.yellow("  Nothing to start.\n"));
      return;
    }
    await this.runServicesCommand(
      up.order,
      "up",
      {
        order: up.order,
        waitDepsFor: (address) =>
          up.depsAs(hardDepsOf(graph, repoOfAddress(address))),
        failFast: true,
        skipHealthyAll: true,
      },
      { named },
    );
  }

  private upTargets(
    order: string[],
    targets: ReadonlySet<string>,
    graph: DerivedGraph,
  ): UpTargets {
    const up = resolveUpTargets(order, this.focusedWs(), { targets, graph });
    this.sayUpTargets(up);
    return up;
  }

  private sayUpTargets(up: UpTargets): void {
    for (const [repo, addrs] of up.expanded)
      console.log(
        chalk.gray(
          `  ${repo} has no up of its own: starting ${addrs.join(", ")}`,
        ),
      );
    if (up.skippedNoUp.length > 0)
      console.log(
        chalk.gray(
          `  Skipping (no local up command): ${up.skippedNoUp.join(", ")}\n`,
        ),
      );
  }

  private async runDerivedDown(
    seed: string,
    dryRun: boolean,
    force = false,
    withDeps = false,
  ): Promise<void> {
    const full = deriveGraph({ scope: "all" });
    const upOrder = this.runtimeOnly(
      withDeps ? deriveStartTargets(full, seed).order : [seed],
      "stopped",
    );
    if (upOrder.length === 0) return;
    const order = [...upOrder].reverse();
    const inClosure = new Set(order);
    const stopsHere = new Set(order.filter((a) => !this.isRemote(a, "down")));
    const atRisk = [
      ...new Set(
        full.edges
          .filter(
            (e) =>
              e.kind !== "jwks" &&
              e.ordering !== false &&
              stopsHere.has(e.to) &&
              !inClosure.has(e.from),
          )
          .map((e) => e.from),
      ),
    ].sort();
    console.log(
      chalk.cyan(
        `\n  Derived down for ${chalk.bold(seed)}${withDeps ? " (+ dependencies)" : ""}`,
      ),
    );
    console.log(chalk.gray(`  Order: ${order.join(" → ")}\n`));
    if (atRisk.length > 0) {
      console.log(
        chalk.yellow(
          `  ⚠ also depends on what this stops: ${atRisk.join(", ")}\n` +
            `    stop or restart them if they misbehave\n`,
        ),
      );
    }
    if (dryRun) {
      await this.runServicesCommand(
        order,
        "down",
        { order },
        { force, named: [seed], dryRun: true },
      );
      return;
    }
    await this.runServicesCommand(
      order,
      "down",
      { order },
      { force, named: [seed] },
    );
  }

  private isRemote(address: string, command: string): boolean {
    const placed = resolveService(address);
    return (
      !!placed &&
      placementRefusal(
        address,
        servicePlacement(
          readManifest(placed.repoPath),
          placed.subsystem,
          "local",
        ),
        (e) => isProductionEnv(e),
        command,
      ) !== null
    );
  }

  protected noRuntimeRepos(workspaces?: string[]): Map<string, string> {
    const out = new Map<string, string>();
    for (const ws of workspaces ?? [undefined])
      for (const s of getWorkspaceServices(ws)) {
        const why = noRuntimeReason(s.repoPath);
        if (why) out.set(s.repoName, why);
      }
    return out;
  }

  private static projectLabel(): string {
    const name = getActiveWorkspace()?.name;
    return name ? `project ${name}` : "this project";
  }

  protected static noRuntimeList(none: Map<string, string>): string {
    return [...none].map(([r, why]) => `${r} (${why})`).join(", ");
  }

  private runtimeOnly(order: string[], verb: "started" | "stopped"): string[] {
    const none = this.noRuntimeRepos();
    const skipped = order.filter((r) => none.has(r));
    if (skipped.length > 0)
      console.log(
        chalk.gray(
          `  Not ${verb} (no runtime of their own): ${skipped.map((r) => `${r} (${none.get(r)})`).join(", ")}`,
        ),
      );
    for (const repo of skipped)
      this.upReport?.noRuntime.push({ repo, why: none.get(repo)! });
    return order.filter((r) => !none.has(r));
  }

  private allWorkspaceOrder(only?: Set<string>): {
    rawOrder: string[];
    graph: DerivedGraph;
  } | null {
    const services = getWorkspaceServices().filter(
      (s) => (!only || only.has(s.repoName)) && repoHasRuntime(s.repoPath),
    );
    if (services.length === 0) return null;
    const repos = new Set(services.map((s) => s.repoName));
    const graph = deriveGraph({ scope: "all" });
    const rank = new Map(orderForUp(graph).map((repo, i) => [repo, i]));
    const rawOrder = [...repos].sort(
      (a, b) =>
        (rank.get(a) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b) ?? Number.MAX_SAFE_INTEGER),
    );
    return { rawOrder, graph };
  }

  private async runAllUp(
    dryRun: boolean,
    plan: boolean,
    pull: boolean,
    only?: Set<string>,
  ): Promise<void> {
    const target = this.allWorkspaceOrder(only);
    if (!target) {
      const none = new Map(
        [...this.noRuntimeRepos()].filter(([r]) => !only || only.has(r)),
      );
      for (const [repo, why] of none)
        this.upReport?.noRuntime.push({ repo, why });
      const ws = DenCliServices.projectLabel();
      console.log(
        chalk.yellow(
          none.size > 0
            ? `\n  Nothing to start in ${ws}: its repos run nothing: ${DenCliServices.noRuntimeList(none)}.\n`
            : `\n  Nothing to start in ${ws}: it has no services.\n`,
        ),
      );
      if (plan && none.size === 0) process.exitCode = 1;
      return;
    }
    const { rawOrder, graph } = target;
    const noAutostartSet = this.noAutostartSet();
    const skippedOff = rawOrder.filter((n) => noAutostartSet.has(n));
    const candidates = rawOrder.filter((n) => !noAutostartSet.has(n));

    if (plan) {
      this.renderUpPlan(
        buildUpPlan(graph, rawOrder, { noAutostart: noAutostartSet }),
      );
      this.renderUpClonePlan(rawOrder);
      return;
    }
    if (dryRun) {
      console.log(
        chalk.cyan(
          `\n  ${only ? "Application" : "Workspace-wide"} up — ${chalk.bold(String(candidates.length))} candidate system(s)`,
        ),
      );
      console.log(chalk.gray(`  Order: ${candidates.join(" → ")}\n`));
      if (skippedOff.length > 0) {
        console.log(
          chalk.gray(`  Skipping (auto-start off): ${skippedOff.join(", ")}\n`),
        );
      }
      console.log(
        chalk.gray(
          "  (--dry-run: not starting anything; a real run clones + sets up any missing managed repos first)\n",
        ),
      );
      return;
    }
    if (candidates.length === 0) {
      console.log(chalk.yellow("\n  Nothing to start.\n"));
      return;
    }

    preflightSecrets();
    if (pull) this.pullManagedClonesFor(candidates);
    const failedClones = await this.ensureManagedClonesFor(candidates);
    if (failedClones.length > 0) {
      console.log(
        chalk.red(
          `\n  Aborting (fail-fast): clone/setup failed for ${failedClones.join(", ")}.\n`,
        ),
      );
      return;
    }

    const up = resolveUpTargets(candidates, this.focusedWs(), {
      targets: new Set(candidates),
      graph,
    });
    const order = up.order;
    const systems = candidates.filter((r) => !up.skippedNoUp.includes(r));
    console.log(
      chalk.cyan(
        `\n  ${only ? "Application" : "Workspace-wide"} up — ${chalk.bold(String(systems.length))} ${noun(systems.length, "system")}`,
      ),
    );
    console.log(chalk.gray(`  Order: ${order.join(" → ")}\n`));
    if (skippedOff.length > 0) {
      console.log(
        chalk.gray(
          `  Skipping (auto-start off): ${skippedOff.join(", ")} ` +
            `(toggle in the web ⋮ menu, or start explicitly with \`${product().cli} up <repo>\`)\n`,
        ),
      );
    }
    this.sayUpTargets(up);
    if (order.length === 0) {
      console.log(chalk.yellow("  Nothing to start.\n"));
      return;
    }
    const repoSet = new Set(systems);
    await this.runServicesCommand(order, "up", {
      order,
      waitDepsFor: (address) =>
        up.depsAs(
          hardDepsOf(graph, repoOfAddress(address)).filter((dep) =>
            repoSet.has(dep),
          ),
        ),
      skipHealthyAll: true,
    });
  }

  private async runAllDown(
    dryRun: boolean,
    force = false,
    only?: Set<string>,
  ): Promise<void> {
    const target = this.allWorkspaceOrder(only);
    if (!target) {
      console.log(
        chalk.yellow(
          `\n  Nothing to stop in ${DenCliServices.projectLabel()}: it has no services.\n`,
        ),
      );
      return;
    }
    const order = [...target.rawOrder].reverse();
    console.log(
      chalk.cyan(
        `\n  ${only ? "Application" : "Workspace-wide"} down — ${chalk.bold(String(order.length))} ${noun(order.length, "system")}`,
      ),
    );
    console.log(chalk.gray(`  Order: ${order.join(" → ")}\n`));
    if (dryRun) {
      console.log(chalk.gray("  (--dry-run: not stopping anything)\n"));
      return;
    }
    await this.runServicesCommand(order, "down", { order }, { force });
    if (!only)
      for (const d of daemonsOutsideWorkspaces())
        printNotice(
          `Warning: ${d.address} is recorded as running (${d.repoPath}) but is in no active project: ` +
            `down -a left it alone. Stop it yourself if it still runs.`,
        );
  }

  protected async cmdServiceUp(args: string[]): Promise<void> {
    if (!this.pickTargetWorkspace("up", args)) return;
    const terminator = args.indexOf("--");
    await this.ensureWorkspaceSeeded();
    const { app, rest } = takeAppFlag(
      terminator === -1 ? args : args.slice(0, terminator),
    );
    const ownArgs = canonicalTargets(rest);
    const dryRun = ownArgs.includes("--dry-run") || ownArgs.includes("-n");
    const plan = ownArgs.includes("--plan");
    const pull = ownArgs.includes("--pull");
    if (app) {
      await this.runAllUp(dryRun, plan, pull, focusedAppRepos(app));
      return;
    }
    const seedArg = ownArgs.find((a) => !a.startsWith("-"));

    if (ownArgs.includes("-a") || ownArgs.includes("--all")) {
      const conflicting = [
        "-x",
        "--exclude",
        "--manifest",
        "--no-derive",
      ].filter((f) => ownArgs.includes(f));
      if (conflicting.length > 0) {
        console.log(
          chalk.red(
            `\n  -a/--all cannot be combined with ${conflicting.join(", ")}.\n`,
          ),
        );
        process.exit(1);
      }
      if (seedArg) {
        console.log(
          chalk.red(
            `\n  -a/--all starts the whole project — drop the repo arg (${seedArg}) or the flag.\n`,
          ),
        );
        process.exit(1);
      }
      await this.runAllUp(dryRun, plan, pull);
      return;
    }

    const forceManifest =
      ownArgs.includes("--manifest") || ownArgs.includes("--no-derive");
    const seed =
      forceManifest || severalNames(ownArgs)
        ? undefined
        : this.derivedSeed(seedArg);

    if (seed) {
      const include = !(
        ownArgs.includes("-x") || ownArgs.includes("--exclude")
      );
      await this.runDerivedUp(seed, include, dryRun, plan, pull);
      return;
    }
    await this.cmdServiceUpManifest(
      ownArgs.filter((a) => !a.startsWith("-")),
      dryRun || plan,
      plan,
    );
  }

  protected async cmdServiceUpJson(args: string[]): Promise<number> {
    const report: UpReport = {
      started: [],
      failed: [],
      alreadyRunning: [],
      skipped: [],
      noRuntime: [],
    };
    const bin = fs.existsSync(
      nodePath.join(getDistRoot(), "bin", product().cli),
    )
      ? `./bin/${product().cli}`
      : product().cli;
    const before = process.exitCode;
    process.exitCode = undefined;
    let error: string | undefined;
    this.upReport = report;
    try {
      await quietStdout(() => this.cmdServiceUp(args));
    } catch (e) {
      if (!(e instanceof ExitRequested)) error = (e as Error).message;
      else if (e.code !== 0) process.exitCode = e.code;
    } finally {
      this.upReport = null;
    }
    const failedExit = process.exitCode !== undefined && process.exitCode !== 0;
    process.exitCode = before;
    const workspace =
      process.env.DEN_WORKSPACE_OVERRIDE ??
      getFocusedWorkspaceName() ??
      undefined;
    const result = (address: string): string =>
      report.failed.includes(address)
        ? "failed"
        : report.started.includes(address)
          ? "started"
          : report.alreadyRunning.includes(address)
            ? "already-running"
            : "skipped";
    const touched = [
      ...new Set([
        ...report.started,
        ...report.alreadyRunning,
        ...report.failed,
        ...report.skipped,
      ]),
    ];
    const services = await Promise.all(
      touched.map(async (address) => {
        const resolved = resolveService(address, workspace);
        let health = "unknown";
        let detail: string | undefined;
        if (resolved && result(address) !== "skipped") {
          const ready =
            result(address) === "started"
              ? await waitForReady(resolved, "local", { timeoutMs: 30_000 })
              : null;
          const h = await checkServiceHealth(resolved, "local");
          health = h.health;
          detail = h.healthDetail ?? ready?.detail;
        }
        return {
          address,
          result: result(address),
          health,
          ...(detail ? { detail } : {}),
        };
      }),
    );
    const unhealthy = services.filter(
      (s) => s.result !== "skipped" && s.health === "error",
    );
    const out: Record<string, unknown> = {
      ok:
        !error &&
        !failedExit &&
        report.failed.length === 0 &&
        unhealthy.length === 0 &&
        (touched.length > 0 || report.noRuntime.length > 0),
      workspace: workspace ?? null,
      ...(this.upActivated ? { activated: this.upActivated } : {}),
      services,
      ...(report.noRuntime.length > 0 ? { noRuntime: report.noRuntime } : {}),
    };
    if (error) {
      out.error = error;
      out.fix = `${bin} doctor --json`;
    } else if (report.failed.length > 0 || unhealthy.length > 0) {
      const names = [
        ...new Set([...report.failed, ...unhealthy.map((s) => s.address)]),
      ];
      out.error = `${names.join(", ")} did not start healthy`;
      out.fix = `${bin} logs ${names[0].split("/")[0]}`;
    } else if (failedExit) {
      out.error = "up failed (its log is on stderr)";
      out.fix = `${bin} up ${args.join(" ")} --plan`.replace(/\s+/g, " ");
    } else if (touched.length === 0 && report.noRuntime.length === 0) {
      out.error =
        "nothing was started: no repo named, and the folder up ran in is not a repo in the project";
      out.fix = `${bin} up -a --json`;
      out.ask = "Which repo should start? (its name, as `repo add` printed it)";
    }
    out.next = out.ok
      ? [`${bin} web up --no-open --json`, `${bin} doctor --json`]
      : [];
    printJson(out);
    return out.ok ? 0 : 1;
  }

  private async cmdServiceUpManifest(
    addresses: string[],
    dryRun = false,
    plan = false,
  ): Promise<void> {
    const targets =
      addresses.length > 0 ? addresses : this.resolveNoArgServiceTargets("up");
    if (targets.length === 0) {
      const here = this.cwdSeedRepo();
      if (here === `${product().cli}`) {
        console.log(
          chalk.yellow(
            `\n  You're in the ${product().cli} repo, which isn't a service itself.\n`,
          ) +
            chalk.gray(
              `  Start a system by name (\`${product().cli} up shop\`), cd into a service repo,\n` +
                `  or run \`${product().cli} graph\` to see the project.\n`,
            ),
        );
      } else if (process.env.DEN_WORKSPACE_OVERRIDE) {
        console.error(
          chalk.red(
            `\n  ${upNeedsTarget(product().cli, process.env.DEN_WORKSPACE_OVERRIDE, plan)}\n`,
          ),
        );
        process.exitCode = 2;
        return;
      } else {
        console.log(
          chalk.yellow(
            "No services specified and no invocation target resolvable — run from a service repo or pass a service name.",
          ),
        );
      }
      if (plan) process.exitCode = 1;
      return;
    }
    if (!dryRun) preflightSecrets();
    await this.runServicesCommand(targets, "up", undefined, {
      named: addresses,
      dryRun,
      plan,
    });
  }

  protected async cmdServiceDown(args: string[]): Promise<void> {
    if (!this.pickTargetWorkspace("down", args)) return;
    const terminator = args.indexOf("--");
    const { app, rest } = takeAppFlag(
      terminator === -1 ? args : args.slice(0, terminator),
    );
    const ownArgs = canonicalTargets(rest);
    const dryRun = ownArgs.includes("--dry-run") || ownArgs.includes("-n");
    const force = ownArgs.includes("--force") || ownArgs.includes("-f");
    if (app) {
      await this.runAllDown(dryRun, force, focusedAppRepos(app));
      return;
    }

    if (ownArgs.includes("-a") || ownArgs.includes("--all")) {
      const conflicting = ["--manifest", "--no-derive"].filter((f) =>
        ownArgs.includes(f),
      );
      if (conflicting.length > 0) {
        console.log(
          chalk.red(
            `\n  -a/--all cannot be combined with ${conflicting.join(", ")}.\n`,
          ),
        );
        process.exit(1);
      }
      const seedArg = ownArgs.find((a) => !a.startsWith("-"));
      if (seedArg) {
        console.log(
          chalk.red(
            `\n  -a/--all stops the whole project — drop the repo arg (${seedArg}) or the flag.\n`,
          ),
        );
        process.exit(1);
      }
      await this.runAllDown(dryRun, force);
      return;
    }

    const forceManifest =
      ownArgs.includes("--manifest") || ownArgs.includes("--no-derive");
    const seedArg = ownArgs.find((a) => !a.startsWith("-"));
    const seed =
      forceManifest || severalNames(ownArgs)
        ? undefined
        : this.derivedSeed(seedArg);

    if (seed) {
      await this.runDerivedDown(
        seed,
        dryRun,
        force,
        ownArgs.includes("--with-deps"),
      );
      return;
    }
    const addresses = ownArgs.filter((a) => !a.startsWith("-"));
    const targets =
      addresses.length > 0
        ? addresses
        : this.resolveNoArgServiceTargets("down");
    await this.runServicesCommand(targets, "down", undefined, {
      force,
      named: addresses,
      dryRun,
    });
  }

  protected async cmdServiceDownJson(args: string[]): Promise<number> {
    const bin = fs.existsSync(
      nodePath.join(getDistRoot(), "bin", product().cli),
    )
      ? `./bin/${product().cli}`
      : product().cli;
    const before = process.exitCode;
    process.exitCode = undefined;
    let error: string | undefined;
    try {
      await quietStdout(() => this.cmdServiceDown(args));
    } catch (e) {
      if (!(e instanceof ExitRequested)) error = (e as Error).message;
      else if (e.code !== 0) process.exitCode = e.code;
    }
    const failedExit = process.exitCode !== undefined && process.exitCode !== 0;
    process.exitCode = before;
    const terminator = args.indexOf("--");
    const own = terminator === -1 ? args : args.slice(0, terminator);
    const all = own.includes("-a") || own.includes("--all");
    const none = this.noRuntimeRepos();
    const named = own.filter((a) => !a.startsWith("-"));
    const noRuntime = named
      .filter((r) => none.has(r))
      .map((repo) => ({ repo, why: none.get(repo)! }));
    const out: Record<string, unknown> = {
      ok: !error && !failedExit,
      workspace:
        process.env.DEN_WORKSPACE_OVERRIDE ?? getFocusedWorkspaceName() ?? null,
      services: named.filter((r) => !none.has(r)),
      ...(noRuntime.length > 0 ? { noRuntime } : {}),
      ...(all ? { all: true } : {}),
    };
    if (!out.ok) {
      out.error = error ?? "down failed (its log is on stderr)";
      out.fix = `${bin} doctor --json`;
    }
    printJson(out);
    return out.ok ? 0 : 1;
  }

  protected async cmdServiceRestart(argv: string[]): Promise<void> {
    if (!this.pickTargetWorkspace("restart", argv)) return;
    const { app, rest: args } = takeAppFlag(argv);
    const dryRun = args.includes("--dry-run") || args.includes("-n");
    if (!dryRun) preflightSecrets();
    if (app) {
      const order =
        this.allWorkspaceOrder(focusedAppRepos(app))?.rawOrder ?? [];
      await this.runServicesCommand(order, "restart", undefined, { dryRun });
      return;
    }
    const filtered = canonicalTargets(args.filter((a) => !a.startsWith("-")));
    const addresses =
      filtered.length > 0
        ? filtered
        : this.resolveNoArgServiceTargets("restart");
    await this.runServicesCommand(addresses, "restart", undefined, {
      named: filtered,
      dryRun,
    });
  }

  protected labelWithAutostart(
    address: string,
    noAutostart: Set<string>,
  ): string {
    const base = chalk.bold(address);
    return noAutostart.has(parseAddress(address).repoName)
      ? `${base} ${chalk.yellow("⏸")}`
      : base;
  }

  protected noAutostartSet(): Set<string> {
    const ws = getActiveWorkspace();
    if (!ws) return new Set();
    return noAutostartRepos(ws.config, readCatalog());
  }
}
