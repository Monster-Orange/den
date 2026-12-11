#!/usr/bin/env node

import { FEATURE_OFF, featureKey, featureOffText } from "../shared/features.js";
import { sandboxErrorHint } from "../shared/agents/sandbox.js";
import chalk from "chalk";
import {
  recordInvocation,
  recordFailure,
  shipFromDetachedSender,
  startTimer,
} from "../logs-audit/dev-metrics/emit.js";
import { upNeedsTarget } from "../projects/up-args.js";
import {
  readWorkspacesFile,
  getFocusedWorkspaceName,
  isWorkspaceActive,
  activateWorkspace,
} from "../projects/environment-manager/workspaces.js";
import { ensureDaemonRegistryLoaded } from "../projects/environment-manager/service-runner.js";
import { isConfigError } from "../shared/config-error.js";
import {
  assertDenConfigValid,
  waiveInvalidOrgs,
  readUserConfig,
  readFeatures,
} from "../shared/den-config.js";
import { cmdApps } from "../apps/applications-command.js";
import * as fs from "fs";
import * as nodePath from "path";
import { runInit } from "../projects/init.js";
import { validateManifest } from "../projects/manifest/validate-manifest.js";
import { getDistRoot, getInvokeCwd } from "../shared/paths.js";
import { runCreate } from "../distribution/create.js";
import { cleanupStaleTabs } from "../sessions/cli-tabs.js";
import { cmdConfig } from "../ui/cli/config-command.js";
import { cmdEdge } from "../edge/edge-command.js";
import { cmdDoctor } from "../doctor/doctor-command.js";
import { cmdSessions } from "../sessions/sessions-command.js";
import { cmdAgents } from "../ui/cli/agents-command.js";
import { cmdUsage } from "../ui/cli/usage-command.js";
import { cmdCoach } from "../coach/coach-command.js";
import { cmdGate } from "../gate/cli/gate-command.js";
import { cmdNotifications } from "../notifications/notifications-command.js";
import { cmdGithub } from "../github/github-command.js";
import { cmdAsk } from "../approvals/ask-command.js";
import { cmdApprovals } from "../approvals/approvals-command.js";
import { cmdFeedback } from "../reports/feedback-command.js";
import { cmdVerify } from "../gate/cli/verify-command.js";
import { cmdHub } from "../hub-link/hub-command.js";
import { cmdService } from "../projects/service-command.js";
import { cmdStack } from "../projects/stack-command.js";
import { cmdTheme } from "../ui/cli/theme-command.js";
import { cmdPlugin } from "../page-kit/plugin-command.js";
import { cmdOrg } from "../projects/org-command.js";
import { cmdWeb } from "../edge/web-command.js";
import { cmdGraph } from "../projects/graph-command.js";
import {
  parseCliArgs,
  ownsSubcommandHelp,
  unknownCommandFlags,
  workspaceFlagRequiresActive,
  type ParsedCliArgs,
} from "../shared/cli/flag-parser.js";

import { product } from "../shared/product.js";
import { useNotificationConfig } from "../notifications/notifications.js";
import {
  nameResolvesIn,
  projectNamedFirst,
} from "../projects/target-workspace.js";
import { DenCliServiceStatus } from "./cli/service-status-cli.js";

useNotificationConfig(() => readUserConfig().notifications);

const TELEMETRY_COMMANDS = new Set<string>([
  "run",
  "view-results",
  "down",
  "menu",
  "web",
  "up",
  "down",
  "restart",
  "status",
  "logs",
  "services",
  "graph",
  "register",
  "relocate",
  "use-local",
  `use-managed`,
  "setup",
  "workspace",
  "org",
  "sync",
  "init",
  "validate",
  "create",
  "local-dev",
  "config",
  "edge",
  "doctor",
  "stack",
  "apps",
  "applications",
  "mcp",
  "sessions",
  "agents",
  "usage",
  "gate",
  "hub",
  "notifications",
  "ask",
  "github",
  "feedback",
  "report",
  "verify",
  "service",
  "theme",
  "plugin",
  "repo",
  "onboard",
]);

const CONFIG_FREE_COMMANDS = new Set<string>([
  "web",
  "mcp",
  "validate",
  "create",
  "config",
  "local-dev",
  "view-results",
  "down",
  "sessions",
  "agents",
  "usage",
  "gate",
  "hub",
  "notifications",
  "ask",
  "github",
  "feedback",
  "report",
]);

function configCheckedCommand(command: string): boolean {
  return TELEMETRY_COMMANDS.has(command) && !CONFIG_FREE_COMMANDS.has(command);
}

function telemetryCommandName(command?: string): string {
  if (!command) return "none";
  if (command === "--help" || command === "-h") return "help";
  if (command === "--version" || command === "-v") return "version";
  return TELEMETRY_COMMANDS.has(command) ? command : "unknown";
}

function telemetryReason(error: unknown): string {
  const name = (error as { constructor?: { name?: string } })?.constructor
    ?.name;
  return name && name !== "Object" ? name : "Error";
}

class DenCLI extends DenCliServiceStatus {
  private static readonly serviceCommands = new Set([
    "up",
    "down",
    "restart",
    "status",
    "logs",
    "services",
  ]);

  async run(): Promise<void> {
    const args = process.argv.slice(2);

    const stopTimer = startTimer();
    shipFromDetachedSender();
    {
      const { setAuditSender } = await import("../logs-audit/config-audit.js");
      const { personServerFor } =
        await import("../sign-in/person-server-cli.js");
      setAuditSender(async (row) => {
        const r = await personServerFor()("POST", "/api/audit/cli", row);
        return !!r && r.status >= 200 && r.status < 300;
      });
    }
    let telCmd = telemetryCommandName(args.find((a) => !a.startsWith("-")));
    process.once("exit", (code) => {
      recordInvocation({
        command: telCmd,
        surface: "cli",
        durationMs: stopTimer(),
        exit: code,
      });
    });

    if (args.length > 0) {
      try {
        const parsed = parseCliArgs(args);
        telCmd = telemetryCommandName(parsed.command);
        {
          const { enterTestPerson, testPersonAsked, testPersonCommand } =
            await import("../test-installs/test-person-cli.js");
          if (testPersonAsked(parsed.flags))
            await enterTestPerson(
              testPersonCommand(parsed.command, parsed.args),
            );
        }
        this.takeProjectName(parsed);
        if (!this.applyGlobalFlags(parsed)) return;
        this.prepareServiceCommand(parsed.command);
        await this.handleCommand(
          parsed.command ? [parsed.command, ...parsed.args] : [],
        );
        await (await import("../logs-audit/config-audit.js")).flushAuditSends();
      } catch (error) {
        recordFailure({
          command: telCmd,
          surface: "cli",
          reason: telemetryReason(error),
          durationMs: stopTimer(),
        });
        console.error(chalk.red(`\n❌ Error: ${(error as Error).message}`));
        printSandboxHint(error);
        await (await import("../logs-audit/config-audit.js")).flushAuditSends();
        process.exit(1);
      }
      return;
    }

    this.displayHelp();
    process.exit(0);
  }

  private takeProjectName(parsed: ParsedCliArgs): void {
    if (parsed.flags.workspace) return;
    if (!["up", "down", "restart"].includes(parsed.command ?? "")) return;
    const named = projectNamedFirst(parsed.args, {
      projects: Object.keys(readWorkspacesFile().workspaces ?? {}),
      focus: getFocusedWorkspaceName(),
      resolves: nameResolvesIn,
    });
    if (!named) return;
    parsed.flags.workspace = named.workspace;
    parsed.args = named.args;
  }

  private applyGlobalFlags(parsed: ParsedCliArgs): boolean {
    if (parsed.flags.workspace) {
      const ws = parsed.flags.workspace;
      const file = readWorkspacesFile();
      if (!file.workspaces[ws]) {
        throw new Error(`Project "${ws}" does not exist`);
      }
      if (
        workspaceFlagRequiresActive(parsed.command ?? "") &&
        !isWorkspaceActive(ws)
      ) {
        if (parsed.command !== "up")
          throw new Error(
            `Project "${ws}" is not active — run \`${product().cli} workspace activate ${ws}\` first`,
          );
        if (!this.activateForUp(ws, parsed.args)) return false;
      }
      process.env.DEN_WORKSPACE_OVERRIDE = ws;
    }

    if (parsed.flags.forceTabs !== undefined) {
      process.env.DEN_FORCE_TABS = parsed.flags.forceTabs ? "1" : "0";
    }

    if (parsed.flags.skipSecrets) {
      process.env.DEN_SKIP_SECRETS = "1";
    }
    return true;
  }

  private activateForUp(ws: string, args: string[]): boolean {
    const end = args.indexOf("--");
    const own = end === -1 ? args : args.slice(0, end);
    const dry = ["--dry-run", "-n", "--plan"].some((f) => own.includes(f));
    const target =
      own.some((a) => !a.startsWith("-")) ||
      own.includes("-a") ||
      own.includes("--all");
    if (!target) {
      console.error(
        chalk.red(
          `\n  ${upNeedsTarget(product().cli, ws, own.includes("--plan"))}\n`,
        ),
      );
      process.exitCode = 2;
      return false;
    }
    if (!dry) {
      activateWorkspace(ws);
      this.upActivated = ws;
    }
    process.stderr.write(
      chalk.gray(
        `\n  ${dry ? "Would make" : "Made"} project "${ws}" active to start it.\n`,
      ),
    );
    return true;
  }

  private prepareServiceCommand(command: string | undefined): void {
    if (!command || !DenCLI.serviceCommands.has(command)) return;
    ensureDaemonRegistryLoaded();
    cleanupStaleTabs();
  }

  private async handleCommand(args: string[]): Promise<void> {
    const command = args[0];

    const terminator = args.indexOf("--");
    const ownArgs = terminator === -1 ? args : args.slice(0, terminator);

    if (command === "verify" && !readFeatures().verify) {
      const error = featureOffText("verify");
      if (ownArgs.includes("--json"))
        console.log(
          JSON.stringify({
            ok: false,
            code: FEATURE_OFF,
            key: featureKey("verify"),
            error,
          }),
        );
      else console.error(error);
      process.exitCode = 1;
      return;
    }

    if (
      command &&
      !["-h", "--help", "-v", "--version"].includes(command) &&
      (ownArgs.includes("-h") || ownArgs.includes("--help")) &&
      !ownsSubcommandHelp(command, ownArgs[1])
    ) {
      this.printCommandHelp(command, ownArgs[1]);
      return;
    }

    if (command) {
      const unknown = unknownCommandFlags(command, args.slice(1));
      if (unknown.length > 0) {
        console.log(
          chalk.red(
            `Unknown flag${unknown.length > 1 ? "s" : ""} for '${command}': ${unknown.join(", ")}`,
          ),
        );
        console.log(
          chalk.gray(
            `Run \`${product().cli} ${command} --help\` for accepted flags`,
          ),
        );
        process.exit(1);
      }
    }

    try {
      if (command && configCheckedCommand(command)) assertDenConfigValid();
      if (command === "down") {
        try {
          assertDenConfigValid();
        } catch (e) {
          if (!isConfigError(e)) throw e;
          console.log(
            chalk.yellow(
              `\n  ⚠ ${e.message}\n  Stopping anyway, without the config's org data. Fix it, then \`${product().cli} validate\`.`,
            ),
          );
          waiveInvalidOrgs();
        }
      }

      switch (command) {
        case "run":
          await this.runTestsCommand(args.slice(1));
          break;

        case "view-results":
          await this.viewResultsCommand();
          break;

        case "menu":
          await this.interactiveMode();
          process.exit(0);
          break;

        case "web": {
          const sub = args[1];
          if (args.includes("--json") && (sub === "down" || sub === "stop")) {
            process.exitCode = await this.cmdWebDownJson(
              args.slice(1).filter((a) => a !== "--json"),
            );
            break;
          }
          if (
            args.includes("--json") &&
            (sub === undefined ||
              sub.startsWith("-") ||
              sub === "up" ||
              sub === "restart")
          ) {
            process.exitCode = await this.cmdWebUpJson(
              args.slice(1).filter((a) => a !== "--json"),
            );
            break;
          }
          await cmdWeb(args.slice(1));
          break;
        }

        case "up":
          if (args.slice(1).includes("--json"))
            process.exitCode = await this.cmdServiceUpJson(
              args.slice(1).filter((a) => a !== "--json"),
            );
          else await this.cmdServiceUp(args.slice(1));
          break;

        case "down":
          if (args.slice(1).includes("--json"))
            process.exitCode = await this.cmdServiceDownJson(
              args.slice(1).filter((a) => a !== "--json"),
            );
          else await this.cmdServiceDown(args.slice(1));
          break;

        case "restart":
          await this.cmdServiceRestart(args.slice(1));
          break;

        case "status":
          await this.cmdServiceStatus(args.slice(1));
          break;

        case "logs":
          await this.cmdLogs(args.slice(1));
          break;

        case "services":
          await this.cmdListServices();
          break;

        case "graph":
          await this.ensureWorkspaceSeeded();
          await cmdGraph(args.slice(1));
          break;

        case "register":
          await this.cmdRegister(args.slice(1));
          break;

        case "repo": {
          const { cmdRepo } = await import("../projects/repo-command.js");
          process.exitCode = await cmdRepo(args.slice(1), validateManifest);
          break;
        }

        case "onboard": {
          const { cmdOnboard } = await import("../projects/onboard-command.js");
          const { probeWebServer } = await import("../ui/cli/mcp-connect.js");
          process.exitCode = await cmdOnboard(args.slice(1), (u) =>
            probeWebServer(u),
          );
          break;
        }

        case "relocate":
          await this.cmdRelocate(args.slice(1));
          break;

        case "use-local":
          await this.cmdUseMode(args.slice(1), "dev-managed");
          break;

        case `use-managed`:
          await this.cmdUseMode(args.slice(1), "managed");
          break;

        case "setup":
          await this.cmdSetup(args.slice(1));
          break;

        case "workspace":
          await this.cmdWorkspace(args.slice(1));
          break;

        case "org":
          cmdOrg(args.slice(1));
          break;

        case "sync":
          await this.cmdSync(args.slice(1));
          break;

        case "init": {
          const initTarget =
            args.slice(1).find((a) => !a.startsWith("-")) ?? getInvokeCwd();
          const real = (p: string) => {
            try {
              return fs.realpathSync(nodePath.resolve(p));
            } catch {
              return nodePath.resolve(p);
            }
          };
          if (real(initTarget) === real(getDistRoot())) {
            await this.seedDefaultWorkspaceFlow(
              "init",
              args.slice(1).includes("--reset"),
              "init",
            );
          } else {
            await runInit(initTarget);
          }
          break;
        }

        case "validate":
          await this.cmdValidate(args.slice(1));
          break;

        case "create": {
          const code = await runCreate(args.slice(1), getInvokeCwd());
          if (code !== 0) process.exit(code);
          break;
        }

        case "local-dev":
          await this.cmdLocalDev(args[1]);
          break;

        case "config":
          await cmdConfig(args.slice(1));
          break;

        case "edge":
          await cmdEdge(args.slice(1));
          break;

        case "doctor":
          process.exitCode = await cmdDoctor(args.slice(1));
          break;

        case "service":
          process.exitCode = await cmdService(args.slice(1));
          break;

        case "stack":
          await cmdStack(args.slice(1));
          break;

        case "theme":
          process.exitCode = await cmdTheme(args.slice(1));
          break;

        case "plugin":
          process.exitCode = await cmdPlugin(args.slice(1));
          break;

        case "apps":
        case "applications":
          await this.ensureWorkspaceSeeded();
          cmdApps(args.slice(1));
          break;

        case "sessions":
          process.exitCode = await cmdSessions(args.slice(1));
          break;

        case "agents":
          process.exitCode = await cmdAgents(args.slice(1));
          break;

        case "usage":
          process.exitCode = await cmdUsage(args.slice(1));
          break;

        case "coach":
          process.exitCode = await cmdCoach(args.slice(1));
          break;

        case "gate":
          process.exitCode = await cmdGate(args.slice(1));
          break;

        case "hub":
          process.exitCode = await cmdHub(args.slice(1));
          break;

        case "notifications":
          process.exitCode = await cmdNotifications(args.slice(1));
          break;

        case "ask":
          process.exitCode = await cmdAsk(args.slice(1));
          break;

        case "approvals":
          process.exitCode = await cmdApprovals(args.slice(1));
          break;

        case "github":
          process.exitCode = await cmdGithub(args.slice(1));
          break;

        case "feedback":
        case "report":
          process.exitCode = await cmdFeedback(args.slice(1));
          break;

        case "verify":
          process.exitCode = await cmdVerify(args.slice(1));
          break;

        case "mcp": {
          const { MCP_CONNECT_SUBCOMMANDS, runMcpConnect } =
            await import("../ui/cli/mcp-connect.js");
          if (
            (MCP_CONNECT_SUBCOMMANDS as readonly string[]).includes(
              args[1] ?? "",
            )
          ) {
            process.exitCode = await runMcpConnect(args.slice(1));
            break;
          }
          await import("../ui/cli/mcp-stdout-guard.js");
          const { runMcp } = await import("../ui/mcp/server.js");
          await runMcp(args.slice(1));
          break;
        }

        case "--help":
        case "-h":
          this.displayHelp();
          break;

        case "--version":
        case "-v":
          this.displayVersion();
          break;

        default:
          console.log(chalk.red(`Unknown command: ${command}`));
          console.log(chalk.gray("Run with --help for usage information"));
          process.exit(1);
      }
    } catch (error) {
      recordFailure({
        command: telemetryCommandName(command),
        surface: "cli",
        reason: telemetryReason(error),
      });
      console.error(chalk.red(`\n❌ Error: ${(error as Error).message}`));
      printSandboxHint(error);
      process.exit(1);
    }
  }
}

const cli = new DenCLI();
cli.run().catch((error) => {
  console.error(chalk.red(`\n❌ Fatal error: ${error.message}`));
  process.exit(1);
});

function printSandboxHint(error: unknown): void {
  const hint = sandboxErrorHint(
    error,
    process.env,
    product().cli,
    process.argv.slice(2),
  );
  if (hint) console.error(chalk.yellow(hint));
}
