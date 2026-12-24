import { DenCliServices, canonicalTargets } from "./services-cli.js";
import {
  takeAppFlag,
  focusedAppRepos,
  describeContributor,
} from "../../apps/applications-command.js";
import {
  takeScopeFlag,
  parseScope,
  scopeView,
  scopeLine,
  ownersSuffix,
} from "../../projects/environment-manager/scope.js";
import {
  getActiveWorkspaces,
  getActiveWorkspace,
  parseAddress,
  readWorkspacesFile,
  isWorkspaceActive,
} from "../../projects/environment-manager/workspaces.js";
import chalk from "chalk";
import {
  getWorkspaceServices,
  resolveService,
  hasRunningOpctlContainers,
} from "../../projects/environment-manager/service-runner.js";
import { spinner as ora } from "../../shared/cli/spinner.js";
import {
  checkCatalogHealth,
  rollupRepoHealth,
  sortByRepoOrder,
  checkServiceHealth,
} from "../../projects/environment-manager/health.js";
import { orderForDown } from "../../projects/environment-manager/derivation/derived-up.js";
import { deriveGraph } from "../../projects/environment-manager/derivation/derive-graph.js";
import { product } from "../../shared/product.js";
import { newTable } from "../../shared/cli/table.js";
import {
  formatRollupLabel,
  formatHealthLabel,
  rollupReasonText,
  healthReasonText,
  formatHealthReason,
  formatHealthDot,
} from "../../doctor/health-display.js";
import { placementSuffix } from "../../projects/manifest/placement.js";
import { loadApplications } from "../../projects/environment-manager/load-applications.js";
import { loadAliasResolver } from "../../projects/environment-manager/derivation/load-alias.js";
import {
  resolveLogsTarget,
  tailServiceLogs,
} from "../../logs-audit/logs-command.js";
import { noRuntimeReason } from "../../projects/repo-kind.js";
import { cliPrompts } from "../../shared/cli/prompts.js";
import { waitForReady } from "../../projects/environment-manager/readiness.js";
import { readCatalog } from "../../projects/environment-manager/catalog.js";
import { localCommandsFor } from "../../projects/stacks/manifest-commands.js";
import { takeWorkspaceFlags } from "../../shared/cli/flag-parser.js";
import { buildSetupPlan, renderClonePlan } from "../../projects/clone-plan.js";
import * as fs from "fs";
import * as nodePath from "path";
import { getDistRoot, getEngineRoot } from "../../shared/paths.js";
import {
  coveredTools,
  setupClonedDependencies,
} from "../../doctor/setup-deps-host.js";
import {
  printJson,
  quietStdout,
  ExitRequested,
} from "../../shared/cli/json-out.js";
import { readWebPort } from "../../edge/config.js";
import { cmdWeb } from "../../edge/web-command.js";
import { readWebUrl, notSetLine } from "../../edge/web-url.js";

function currentWebPort(): number | null {
  try {
    return readWebPort();
  } catch {
    return null;
  }
}

export class DenCliServiceStatus extends DenCliServices {
  protected async cmdServiceStatus(argv: string[] = []): Promise<void> {
    await this.ensureWorkspaceSeeded();
    const { app, rest: appRest } = takeAppFlag(argv);
    const scoped = takeScopeFlag(appRest);
    const args = scoped.rest;
    const scopeArg =
      scoped.scope === null
        ? null
        : parseScope(scoped.scope, getActiveWorkspaces());
    if (scoped.error || (scopeArg && !scopeArg.ok)) {
      console.log(
        chalk.red(
          `\n  ${scoped.error ?? (scopeArg && !scopeArg.ok ? scopeArg.error : "")}\n`,
        ),
      );
      process.exit(1);
    }
    const named = process.env.DEN_WORKSPACE_OVERRIDE
      ? getActiveWorkspace()
      : null;
    const view =
      named && !scopeArg
        ? {
            scope: named.name,
            fellBack: false,
            workspaces: [named],
            focus: named.name,
          }
        : scopeView(scopeArg?.ok ? scopeArg.value : undefined);
    const repoArgs = canonicalTargets(args.filter((a) => !a.startsWith("-")));
    const namedRepos = new Set(repoArgs.map((a) => parseAddress(a).repoName));
    if (namedRepos.size > 0) {
      const inView = new Set(
        view.workspaces.flatMap((w) =>
          getWorkspaceServices(w.name).map((s) => s.repoName),
        ),
      );
      const missing = [...namedRepos].filter((r) => !inView.has(r));
      if (missing.length > 0) {
        const where =
          view.workspaces.length === 1
            ? `project ${view.workspaces[0].name}`
            : "the active projects";
        console.log(
          chalk.red(
            `\n  ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not in ${where}.\n`,
          ),
        );
        process.exit(1);
      }
    }
    const appRepos = app ? focusedAppRepos(app) : null;
    const only =
      namedRepos.size === 0
        ? appRepos
        : new Set([...namedRepos].filter((r) => !appRepos || appRepos.has(r)));
    const verbose = args.includes("--verbose") || args.includes("--all");
    const spinner = ora("Checking service health...").start();
    const raw = (
      await checkCatalogHealth(
        undefined,
        "local",
        view.workspaces.filter((w) => w.config),
      )
    ).filter((h) => !only || only.has(h.repoName));
    const rolled = verbose ? raw : rollupRepoHealth(raw);
    const order = orderForDown(deriveGraph({ scope: "all" }));
    const results = sortByRepoOrder(rolled, order);
    spinner.stop();
    const noAutostart = this.noAutostartSet();

    if (results.length === 0) {
      const none = new Map(
        [...this.noRuntimeRepos(view.workspaces.map((w) => w.name))].filter(
          ([r]) => !only || only.has(r),
        ),
      );
      console.log(
        chalk.yellow(
          none.size > 0
            ? `\n  No services to check: ${DenCliServices.noRuntimeList(none)} ${none.size === 1 ? "has no runtime of its own" : "have no runtime of their own"}.\n`
            : `\n  No services registered. Run: ${product().cli} register\n`,
        ),
      );
      return;
    }

    console.log(chalk.cyan(`\n  ${scopeLine(view)}\n`));

    const table = newTable({
      head: ["Service", "Mode", "Branch", "Health", "Reason"],
      style: { head: ["cyan"] },
    });

    for (const r of results) {
      const healthStr = r.rollup
        ? formatRollupLabel(r.rollup)
        : formatHealthLabel(r.health);
      const rolledWhy = r.rollup ? rollupReasonText(r.rollup) : "";
      const reasonStr =
        r.rollup && r.rollup.state !== "unknown"
          ? chalk.gray(
              [r.rollup.state === "down" ? healthReasonText(r) : "", rolledWhy]
                .filter(Boolean)
                .join("; ")
                .slice(0, 60),
            )
          : formatHealthReason(r) ||
            (rolledWhy ? chalk.gray(rolledWhy.slice(0, 60)) : "");
      const placed = placementSuffix({
        runs: r.runs ?? "none",
        target: r.target ?? null,
      });

      table.push([
        this.labelWithAutostart(r.address, noAutostart) +
          chalk.gray(ownersSuffix(r.workspaces)) +
          (placed ? chalk.cyan(`  ${placed}`) : ""),
        r.mode === "dev-managed"
          ? chalk.blue("dev-managed")
          : chalk.magenta("managed"),
        r.branch ?? chalk.gray("(dev-managed)"),
        healthStr,
        reasonStr,
      ]);
    }

    console.log(table.toString());
    if (
      results.some((r) => noAutostart.has(parseAddress(r.address).repoName))
    ) {
      console.log(chalk.gray("  ⏸ auto-start off — not started by up"));
    }
    if (!verbose && raw.length !== results.length) {
      console.log(
        chalk.gray(
          `  ▪ one row per repo, rolled up from its checked services — \`${product().cli} status --verbose\` for each`,
        ),
      );
    }
    const contributors = loadApplications()
      .filter((a) => !app || a.name === app)
      .flatMap((a) => a.contributors);
    if (contributors.length > 0) {
      console.log(chalk.cyan("\n  Contributes (no runtime of its own):"));
      for (const c of contributors)
        console.log(`    ${describeContributor(c)}`);
    }
    console.log();
  }

  protected async cmdLogs(args: string[]): Promise<void> {
    await this.ensureWorkspaceSeeded();
    const alias = loadAliasResolver();
    const target = resolveLogsTarget(canonicalTargets(args, 1), alias);
    if (target.kind === "unknown-repo") {
      console.log(chalk.red(`\n  Unknown repo: ${target.arg}\n`));
      process.exit(1);
    }
    if (target.kind === "no-cwd-repo") {
      console.log(
        chalk.red(
          "\n  Not inside a known repo — run from a repo folder or pass a repo name.\n",
        ),
      );
      process.exit(1);
    }

    let resolved = resolveService(target.target);
    if (!resolved) {
      console.log(
        chalk.red(
          `\n  Service "${target.target}" not found in catalog or active project.\n`,
        ),
      );
      process.exit(1);
    }

    const why = noRuntimeReason(resolved.repoPath);
    if (why) {
      console.log(
        chalk.gray(
          `\n  ${resolved.repoName} has no runtime of its own (${why}): no service logs.\n`,
        ),
      );
      return;
    }

    const running =
      hasRunningOpctlContainers(resolved) ||
      (await checkServiceHealth(resolved, "local")).health === "ok";

    let justStarted = false;
    if (!running) {
      const interactive = !!(process.stdin.isTTY && process.stdout.isTTY);
      if (!interactive) {
        console.error(
          chalk.red(`${resolved.address} is not running.`) +
            chalk.gray(
              ` Start it with '${product().cli} up ${target.target}', then re-run '${product().cli} logs'.`,
            ),
        );
        process.exit(1);
      }
      console.log(
        chalk.yellow(
          `\n  ${resolved.address} is not running (no container or healthy endpoint).`,
        ),
      );
      const start = await cliPrompts.confirm(
        `Start it now with '${product().cli} up ${target.target}'?`,
        true,
      );
      if (!start) {
        console.log(chalk.gray("\n  Nothing to tail.\n"));
        process.exit(0);
      }
      await this.cmdServiceUp([target.target]);
      justStarted = true;

      resolved = resolveService(target.target) ?? resolved;
      const addr = resolved.address;
      const spinner = ora(`Waiting for ${addr} to become ready...`).start();
      const ready = await waitForReady(resolved, "local", {
        onTick: (detail) => {
          spinner.text = `Waiting for ${addr}: ${detail}`;
        },
      });
      if (!ready.ok) {
        spinner.warn(
          chalk.yellow(
            `${resolved.address} is still not healthy (${ready.detail}) — tailing its startup log anyway.`,
          ),
        );
      } else if (ready.skipped) {
        spinner.stop();
      } else {
        spinner.succeed(`${resolved.address} is ready`);
      }
    }

    const code = await tailServiceLogs(
      resolved,
      justStarted ? { waitForSourceMs: 15_000 } : {},
    );
    process.exit(code === 0 ? 0 : 1);
  }

  protected async cmdListServices(): Promise<void> {
    await this.ensureWorkspaceSeeded();
    const spinner = ora("Loading services...").start();
    const catalog = readCatalog();
    const results = await checkCatalogHealth(catalog);
    spinner.stop();
    const noAutostart = this.noAutostartSet();

    if (results.length === 0) {
      console.log(chalk.yellow("\n  No services registered.\n"));
      console.log(
        chalk.gray(`  Register a repo: ${product().cli} register <path>\n`),
      );
      return;
    }

    const table = newTable({
      head: ["Service", "Mode", "Health", "Commands"],
      style: { head: ["cyan"] },
    });

    for (const r of results) {
      const healthStr = formatHealthDot(r.health);

      let cmds: string[] = [];
      try {
        cmds = Object.keys(localCommandsFor(r, this.focusedWs()));
      } catch {
        /* empty */
      }

      const placed = placementSuffix({
        runs: r.runs ?? "none",
        target: r.target ?? null,
      });
      table.push([
        this.labelWithAutostart(r.address, noAutostart) +
          (placed ? chalk.cyan(`  ${placed}`) : ""),
        r.mode === "dev-managed"
          ? chalk.blue("dev-managed")
          : chalk.magenta("managed"),
        healthStr,
        placed ? chalk.gray("—") : cmds.join(", "),
      ]);
    }

    console.log(table.toString());
    if (
      results.some((r) => noAutostart.has(parseAddress(r.address).repoName))
    ) {
      console.log(chalk.gray("  ⏸ auto-start off — not started by up"));
    }
    console.log();
  }

  protected async cmdSetup(rawArgs: string[]): Promise<void> {
    const { workspaces: planWs, rest: args } = takeWorkspaceFlags(rawArgs);
    const allActive = args.includes("--all-active");
    const force = args.includes("--force") || args.includes("-f");
    const names = args.filter((a) => !a.startsWith("-"));

    if (args.includes("--plan")) {
      let plan: ReturnType<typeof buildSetupPlan>;
      try {
        plan = buildSetupPlan(names, { workspaces: planWs, allActive });
      } catch (e) {
        console.error(chalk.red(`\n  ${(e as Error).message}\n`));
        process.exitCode = 1;
        return;
      }
      console.log(chalk.bold("\n  Setup plan (no changes will be made):\n"));
      for (const line of renderClonePlan(plan, product().cli))
        console.log(`  ${line}`.trimEnd());
      console.log();
      return;
    }
    if (planWs.length > 1 || allActive) {
      console.error(
        chalk.red(
          `\n  More than one -w, and --all-active, go with --plan: setup itself works on one project (-w <project>, or the one the named repos are in, else the focus).\n`,
        ),
      );
      process.exitCode = 1;
      return;
    }
    if (planWs.length === 1) {
      const ws = planWs[0];
      if (!readWorkspacesFile().workspaces[ws]) {
        console.error(chalk.red(`\n  Project "${ws}" does not exist\n`));
        process.exitCode = 1;
        return;
      }
      if (!isWorkspaceActive(ws)) {
        console.error(
          chalk.red(
            `\n  Project "${ws}" is not active — run \`${product().cli} workspace activate ${ws}\` first\n`,
          ),
        );
        process.exitCode = 1;
        return;
      }
      process.env.DEN_WORKSPACE_OVERRIDE = ws;
    } else if (!this.pickTargetWorkspace("setup", args)) return;

    const covered =
      process.env.DEN_SETUP_DEPS === "1" ? coveredTools(getEngineRoot()) : null;
    this.cloneMissingManagedRepos();
    if (covered) await setupClonedDependencies(getEngineRoot(), covered);

    const services = getWorkspaceServices();
    if (services.length === 0) {
      console.log(
        chalk.yellow(
          `\n  No services in active project. Run: ${product().cli} register\n`,
        ),
      );
      return;
    }

    const matches = (name: string, s: (typeof services)[number]): boolean => {
      if (name === s.address || name === s.repoName) return true;
      const r = resolveService(name);
      return !!r && (r.address === s.address || r.repoName === s.address);
    };
    const unmatched = names.filter((n) => !services.some((s) => matches(n, s)));
    if (unmatched.length > 0) {
      const ws = getActiveWorkspace()?.name;
      const why = ws ? `Not in project ${ws}` : "Name a project";
      console.error(
        chalk.red(
          `\n  ✗ ${why}: ${unmatched.join(", ")}. Nothing was set up.\n`,
        ),
      );
      process.exitCode = 1;
      return;
    }
    let targets =
      names.length > 0
        ? services.filter((s) => names.some((n) => matches(n, s)))
        : services;

    if (names.length === 0 && !force) {
      const skipped = [
        ...new Set(
          targets
            .filter((s) => s.mode === "dev-managed")
            .map((s) => s.repoName),
        ),
      ];
      targets = targets.filter((s) => s.mode === "managed");
      if (skipped.length > 0) {
        console.log(
          chalk.gray(
            `\n  Skipping dev-managed (your own checkouts): ${skipped.join(", ")}` +
              `\n  Include them with \`${product().cli} setup --force\`, or name one explicitly.`,
          ),
        );
      }
    }

    const explicitAddrs = new Set(
      names.filter(
        (n) => n.includes("/") && targets.some((s) => s.address === n),
      ),
    );
    const seenRepos = new Set<string>();
    const runList: Array<{ label: string; target: string; path: string }> = [];
    for (const svc of targets) {
      if (explicitAddrs.has(svc.address)) {
        runList.push({
          label: svc.address,
          target: svc.address,
          path: svc.repoPath,
        });
      } else if (!seenRepos.has(svc.repoName)) {
        seenRepos.add(svc.repoName);
        runList.push({
          label: svc.repoName,
          target: svc.repoName,
          path: svc.repoPath,
        });
      }
    }

    for (const item of runList) {
      console.log(
        chalk.cyan(`\n  ▶ Setup: ${chalk.bold(item.label)} (${item.path})`),
      );
      await this.runServicesCommand([item.target], "setup");
    }
  }

  protected async cmdWebDownJson(args: string[]): Promise<number> {
    const { parseWebCommandArgs, webProbeTarget } =
      await import("../../edge/web-command.js");
    const { probeWebServer } = await import("../../ui/cli/mcp-connect.js");
    const bin = fs.existsSync(
      nodePath.join(getDistRoot(), "bin", product().cli),
    )
      ? `./bin/${product().cli}`
      : product().cli;
    let port: number;
    try {
      port = parseWebCommandArgs(args).port;
    } catch (e) {
      printJson({
        ok: false,
        error: (e as Error).message,
        fix: `${bin} web down --json`,
      });
      return 2;
    }
    const url = `http://${webProbeTarget(process.env.DEN_BIND_HOST, port).hostHeader}`;
    const was = (await probeWebServer(url)).kind === "up";
    let error: string | undefined;
    try {
      await quietStdout(() => cmdWeb(args));
    } catch (e) {
      if (!(e instanceof ExitRequested) || e.code !== 0)
        error = (e as Error).message;
    }
    let probe = await probeWebServer(url);
    const deadline = Date.now() + 10_000;
    while (!error && probe.kind === "up" && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
      probe = await probeWebServer(url);
    }
    const running = probe.kind === "up";
    const out: Record<string, unknown> = {
      ok: !error && !running,
      url: readWebUrl()?.url ?? null,
      port,
      running: error && !running ? null : running,
      stopped: !error && was && !running,
    };
    if (!out.ok) {
      out.error = error ?? `the web server still answers on port ${port}`;
      out.fix = `${bin} doctor --json`;
    }
    printJson(out);
    return out.ok ? 0 : 1;
  }

  protected async cmdWebUpJson(args: string[]): Promise<number> {
    const { parseWebCommandArgs, webProbeTarget } =
      await import("../../edge/web-command.js");
    const { probeWebServer } = await import("../../ui/cli/mcp-connect.js");
    const bin = fs.existsSync(
      nodePath.join(getDistRoot(), "bin", product().cli),
    )
      ? `./bin/${product().cli}`
      : product().cli;
    let port: number;
    try {
      port = parseWebCommandArgs(args).port;
    } catch (e) {
      printJson({
        ok: false,
        error: (e as Error).message,
        fix: `${bin} web up --no-open --json`,
      });
      return 2;
    }
    const followsLease = port === currentWebPort();
    let error: string | undefined;
    try {
      await quietStdout(() => cmdWeb(args));
    } catch (e) {
      if (!(e instanceof ExitRequested) || e.code !== 0)
        error = (e as Error).message;
    }
    if (followsLease) port = currentWebPort() ?? port;
    const url = `http://${webProbeTarget(process.env.DEN_BIND_HOST, port).hostHeader}`;
    let probe = await probeWebServer(url);
    const deadline = Date.now() + 30_000;
    while (!error && probe.kind !== "up" && probe.kind !== "foreign") {
      if (Date.now() > deadline) break;
      await new Promise((r) => setTimeout(r, 500));
      probe = await probeWebServer(url);
    }
    const address = readWebUrl();
    const out: Record<string, unknown> = {
      ok: !error && probe.kind === "up",
      url: address?.url ?? null,
      ...(address ? {} : { address: notSetLine(bin) }),
      port,
      ...(probe.kind === "up" && probe.version
        ? { version: probe.version }
        : {}),
    };
    if (error && probe.kind !== "foreign") {
      out.error = error;
      out.fix = `${bin} web restart --no-open --json`;
    } else if (probe.kind === "foreign") {
      out.error = `${probe.who} answers on port ${port}, not this distribution's web server`;
      out.ask = `Another Den distribution uses port ${port}. Which port should ${product().title} use? (web.port in config/local/user.yml)`;
    } else if (probe.kind !== "up") {
      out.error = error ?? `the web server is not answering on port ${port}`;
      out.fix = `${bin} web restart --no-open --json`;
    }
    printJson(out);
    return out.ok ? 0 : 1;
  }
}
