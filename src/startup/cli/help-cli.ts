import { product } from "../../shared/product.js";
import { SESSIONS_HELP } from "../../sessions/sessions-command.js";
import { AGENTS_HELP } from "../../ui/cli/agents-command.js";
import { USAGE_HELP } from "../../ui/cli/usage-command.js";
import { COACH_HELP } from "../../coach/coach-command.js";
import { GATE_HELP } from "../../gate/cli/gate-command.js";
import { HUB_HELP } from "../../hub-link/hub-command.js";
import { NOTIFICATIONS_HELP } from "../../notifications/notifications-command.js";
import { ASK_HELP } from "../../approvals/ask-command.js";
import { APPROVALS_HELP } from "../../approvals/approvals-command.js";
import { GITHUB_HELP } from "../../github/github-command.js";
import { FEEDBACK_HELP } from "../../reports/feedback-command.js";
import { VERIFY_HELP } from "../../gate/cli/verify-command.js";
import { DEN_BANNER_LINES, DEN_DIVIDER } from "../../shared/banner.js";
import chalk from "chalk";
import { displayWebHelp } from "../../edge/web-command.js";
import { AGENT_SETUP_LINE } from "../../shared/agent-setup.js";
import { getEngineRoot } from "../../shared/paths.js";
import * as fs from "fs";
import * as nodePath from "path";
import { execSync } from "child_process";

const DEN_HELP_DESCRIPTION = `  ${product().title} - local-first test, service, and project orchestration`;

export const WORKSPACE_SUBCOMMANDS: {
  name: string;
  usage: string;
  lines: string[];
}[] = [
  {
    name: "list",
    usage: "list [--org <id>]",
    lines: [
      "every project, the active set, the focus and its org;",
      "--org <id> lists one org's projects",
    ],
  },
  {
    name: "activate",
    usage: "activate <n>",
    lines: ["add a project to the active set"],
  },
  {
    name: "deactivate",
    usage: "deactivate <n>",
    lines: [
      "remove it from the active set and stop the services",
      "only it owns. Only services {cli} tracks: compose",
      "stacks keep running; stop them with `{cli} down <repo>`",
    ],
  },
  {
    name: "focus",
    usage: "focus <n>",
    lines: ["make an active project the default for commands"],
  },
  {
    name: "use",
    usage: "use <n>",
    lines: ["activate and focus a project"],
  },
  {
    name: "create",
    usage: "create [n]",
    lines: ["create an empty project"],
  },
  {
    name: "delete",
    usage: "delete <n>",
    lines: ["delete a project (and its directory)"],
  },
  {
    name: "code",
    usage: "code [n]",
    lines: ["open it in your editor (VS Code: a .code-workspace)"],
  },
  {
    name: "seed",
    usage: "seed",
    lines: [
      "fill projects from the distribution's blueprint",
      "(defaults.workspace / defaults.workspaces), all managed",
    ],
  },
];

const COMMAND_HELP: Record<string, { usage: string; lines: string[] }> = {
  down: {
    usage: "down [repo] [-w <project>] [flags]",
    lines: [
      "Stop the cwd (or named) repo; --with-deps also stops what it sits on (its",
      "derived closure, in reverse order), naming anything else that uses it.",
      "-a/--all stops EVERY project system (reverse derived order, cwd-agnostic;",
      "every down script runs — no already-stopped skip).",
      "Flags: -w/--workspace <ws> (that active project, not the focused one; focus stays) · -a/--all · -A/--app <app> · --with-deps · -n/--dry-run (print order, stop nothing) · --manifest (legacy depends_on)",
    ],
  },
  restart: {
    usage: "restart [service...] [-w <project>] [-A <app>] [-n|--dry-run]",
    lines: [
      `Restart the given services, or every repo in an application (\`${product().cli} apps\`).`,
      "-w/--workspace <ws> acts in that active project instead of the focused one; focus stays.",
    ],
  },
  status: {
    usage: "status [<repo>…] [-A <app>] [--scope <all|project>] [--verbose]",
    lines: [
      "Show service health for what is in view: every active project by",
      "default (the web UI's scope), or --scope <project> for one. A",
      "service several projects share is listed once, with its owners.",
      "--verbose (or --all) shows one row per service instead of per repo.",
      "Name repos to show only those.",
    ],
  },
  logs: {
    usage: "logs [repo|repo/subsystem]",
    lines: [
      "Tail live local logs for the cwd (or named) repo's front-door service.",
      "Sources, in order: the manifest's logs.local command, the service's",
      `running container (docker logs -f), or the ${product().cli} daemon startup log.`,
      `If the repo isn't running, offers to start it first (${product().cli} up).`,
    ],
  },
  services: {
    usage: "services",
    lines: ["List all registered services in the catalog."],
  },
  register: {
    usage: "register [path] [-w <project>] [--org <id>]",
    lines: [
      "With a path: add that checkout (dev-managed) under its manifest name.",
      "Without one: pick the repo interactively. A managed clone is picked",
      "from the focused project's org; --org <id> picks from another.",
      "-w writes that project (active or not) and leaves focus alone.",
    ],
  },
  repo: {
    usage:
      'repo add <path|git-url> [--sidecar] [-w <project>] [--name <repo>] [--run "<cmd>"] [--health <url>] [--dry-run] [--json] | repo detect <folder> [--json]',
    lines: [
      "Add a repo with no prompts, never writing into it. A repo with no",
      "manifest (or --sidecar) gets a side-car manifest in manifests/, detected",
      "from its Makefile, compose file or package.json scripts. Safe to re-run.",
      "--dry-run prints the side-car it would write, validated, and writes nothing.",
      "detect: the git repos in a folder in your home, how each runs, and",
      "suggested projects. `{cli} repo add --help` says more.",
    ],
  },
  onboard: {
    usage: "onboard status [--json]",
    lines: [
      "What's set up (a distribution, the web server, projects, repos, a",
      "running service, Den's MCP) and the one next step, with its command.",
      "Reads only; it never runs an agent's CLI.",
    ],
  },
  relocate: {
    usage: "relocate <repo> <path> [--dry-run] [--force] [-w <project>]",
    lines: [
      "Point every project's dev-managed entries for <repo> at <path>.",
      "Refuses a path that is missing, holds a different repo, or has",
      "neither a manifest nor a remote naming this one (unless --force).",
      "-w limits it to that project; focus never changes.",
    ],
  },
  setup: {
    usage:
      "setup [service...] [-w <project>] [--force|-f] [--plan [-w <project>]... [--all-active]]",
    lines: [
      "Run 'make setup' once per system (clones missing managed repos first).",
      "Default targets MANAGED clones only — setup's codegen/installs",
      "shouldn't touch your own dev-managed checkouts uninvited.",
      "--force (-f) includes dev-managed repos; naming a service always works.",
      "--plan prints each repo's org and clone URL and stops: nothing is",
      "cloned, seeded or written (on a fresh machine: the blueprint's plan).",
      "It plans the focused project; -w <project> (repeatable) plans those,",
      "--all-active every active one. Repos only other projects hold are named.",
      "Without --plan, -w <project> sets up that project's systems instead of the focused one's.",
    ],
  },
  org: {
    usage: "org list [--org <id>]",
    lines: [
      "Every org: its label, its projects, whether it is the default",
      "(github_org), and any org warnings. A project's org is its own org:,",
      "then the blueprint's org:, then its repos' one catalog owner, then",
      "github_org.",
    ],
  },
  sync: {
    usage: "sync [service...]",
    lines: ["Check managed repos for upstream updates and offer to pull."],
  },
  workspace: {
    usage: `workspace <${WORKSPACE_SUBCOMMANDS.map((c) => c.name).join("|")}> [name]`,
    lines: [
      "Manage projects (named sets of services + their modes).",
      "",
      ...WORKSPACE_SUBCOMMANDS.flatMap((c) =>
        c.lines.map(
          (line, i) => `  ${(i === 0 ? c.usage : "").padEnd(16)}  ${line}`,
        ),
      ),
    ],
  },
  run: {
    usage: "run [options]",
    lines: ["Run tests (interactive picker, or pillar/module/env flags)."],
  },
  "view-results": {
    usage: "view-results",
    lines: ["Browse recent test results."],
  },
  create: {
    usage:
      "create <name> [dir] [--title <title>] [--cli <cli>] [--env-prefix <PREFIX>]",
    lines: [
      "Scaffold a new distribution (den.yml, config, bin shim, Makefile) in [dir].",
      "Also: npx @monster-orange/den@latest create <name>. See docs/distributions.md.",
    ],
  },
  validate: {
    usage: "validate [path|url]",
    lines: [
      `Validate a ${product().manifestYml} manifest (defaults to the cwd repo).`,
    ],
  },
  init: {
    usage: "init [repo-dir]",
    lines: [
      `In the ${product().cli} root: seed/reset the default project (all repos managed).`,
      `In a service repo: scaffold that repo's ${product().manifestYml} manifest.`,
    ],
  },
  config: {
    usage: "config [get|set ...|propose <key>=<value> --reason <why>]",
    lines: [
      `View or edit ${product().cli} configuration.`,
      "propose: ask the person to change one setting (the held write setting_change),",
      "as an agent does; Den checks it first and the person allows it in Den.",
    ],
  },
  apps: {
    usage: "apps [--json]   (alias: applications)",
    lines: [
      "Org > Application > Repo > Services. Applications: config `applications:`,",
      "manifest `application:`; any other repo is its own application.",
      "Act on one: up|down|restart|status -A <app>.",
    ],
  },
  stack: {
    usage:
      "stack [ls|up|down|restart|health|ps|logs] <name…> [--build] [-w <project>]",
    lines: [
      "Run repos' compose stacks with no host ports, at https://<route>.<stack>.<edge.domain>.",
      "stack exec <stack> <service> [--timeout <s>] -- <command…>: one command in a running service, no shell, exits with its code.",
    ],
  },
  edge: {
    usage: "edge [up|down|status|trust|untrust|routes]",
    lines: [
      "This org's edge: routes at <name>.<edge.domain>, TLS as edge.tls says",
      "(none | mkcert | files). trust/untrust exist only under mkcert.",
    ],
  },
  doctor: {
    usage: "doctor [--probe] [--json]",
    lines: [
      "--json: one object, { ok, checks: [{ id, status: ok|warn|fail, detail, fix?, ask? }] }:",
      "Node 22.13+, git, Docker (only when a registered repo needs it), the web",
      "server and Den's MCP through it, then each strategy below. Exit 1 on a fail.",
      "Each strategy kind (secrets, tls): the one selected, whether it was implicit,",
      "and whether it can work here (a PATH check; nothing is run or prompted).",
      "--probe: start a short probe session (through the session host) for a",
      "plain session and each available runtime's agent env; key names only.",
      "Exit 1 when a runtime's scrubEnv name or a credential-shaped variable",
      "reaches one. Without the PTY module it says unavailable, not failed.",
    ],
  },
  plugin: {
    usage:
      "plugin [list] | validate [dir] | add <repo>[/<subpath>]@<ref> [--track] [--yes] | update <id> @<ref> | remove <id>",
    lines: [
      "Plugins (den.plugin/v1) in plugins/<id>/: local (the distribution's own, no lock entry)",
      "or added (vendored at an exact ref, pinned in plugins.lock.json). list checks each",
      "against the lock; validate checks every manifest. add refuses file:// sources.",
    ],
  },
  theme: {
    usage:
      "theme [list] | validate [dir] | new <id> | add <repo>[/<subpath>]@<ref> | remove <id>",
    lines: [
      "Web UI themes (den.theme/v1). add fetches one at an exact ref, validates it",
      "(schema, contrast in both modes, files) and vendors it into plugins/<id>/",
      "with a plugins.lock.json entry; commit both. list checks them against the lock.",
    ],
  },
  mcp: {
    usage: "mcp [--port <web port>] [--list | --call <tool> ['<json args>']]",
    lines: [
      "An MCP server over stdio for agents: a client of the running web server",
      `(\`${product().cli} web up\`). Read tools always; actions only as named in mcp.actions.`,
      "--list prints the tool names; --call runs one tool and prints its result.",
    ],
  },
  service: {
    usage: "service [install|status|print|uninstall]",
    lines: [
      "The web UI as a macOS launchd service, started at login. Label and logs:",
      "config web.service { label, logs }.",
    ],
  },
  "local-dev": {
    usage: "local-dev [on|off]",
    lines: [
      "Toggle the local-dev experience (web Projects page + service mgmt).",
    ],
  },
  menu: {
    usage: "menu",
    lines: ["Open the interactive menu (pillar/module/env picker)."],
  },
  sessions: SESSIONS_HELP,
  agents: AGENTS_HELP,
  usage: USAGE_HELP,
  coach: COACH_HELP,
  gate: GATE_HELP,
  hub: HUB_HELP,
  notifications: NOTIFICATIONS_HELP,
  ask: ASK_HELP,
  approvals: APPROVALS_HELP,
  github: GITHUB_HELP,
  feedback: {
    ...FEEDBACK_HELP,
    usage: FEEDBACK_HELP.usage.replace(/^report/, "feedback"),
  },
  report: FEEDBACK_HELP,
  verify: VERIFY_HELP,
};

export class DenCliHelp {
  private displayHelpBanner(): void {
    console.log();
    for (const line of DEN_BANNER_LINES) {
      console.log(chalk.cyan(line));
    }
    console.log();
    console.log(chalk.bold(DEN_HELP_DESCRIPTION));
    console.log(chalk.gray(DEN_DIVIDER));
    console.log();
  }

  private printUpHelp(): void {
    console.log();
    console.log(chalk.bold(`  ${product().cli} up [repo] [flags]`));
    console.log();
    console.log(
      "  Bring up the current repo (or [repo]) and its derived dependency closure,",
    );
    console.log(
      "  ordered by the dependency graph. By default the current/seed repo IS started.",
    );
    console.log();
    console.log(chalk.bold("  Flags:"));
    const row = (f: string, d: string) =>
      console.log(
        `    ${chalk.cyan(f.padEnd(Math.max(20, f.length + 2)))}${d}`,
      );
    row(
      "-x, --exclude",
      "start only the dependencies, not the current/seed repo",
    );
    row(
      "-a, --all",
      "start EVERY project system in derived order (cwd-agnostic; skips auto-start-off)",
    );
    row(
      "-A, --app <app>",
      `start every repo in an application (\`${product().cli} apps\`), in derived order`,
    );
    row("-n, --dry-run", "print the start order without starting anything");
    row(
      "--plan",
      "show the classified plan (commands, optional/interactive) and stop",
    );
    row(
      "--pull",
      "fast-forward managed clones in the start set first (ff-only; dev-managed untouched)",
    );
    row(
      "--manifest",
      `use legacy ${product().manifestYml} depends_on instead of the derived graph`,
    );
    row(
      "-w, --workspace <ws>",
      "act in that (active) project instead of the focused one; focus stays",
    );
    row("--skip-secrets", "skip the secrets-backend sign-in preflight");
    row(
      "--json",
      "log on stderr; stdout: { ok, services: [{ address, result, health }], fix? }",
    );
    row("-h, --help", "show this help");
    console.log();
  }

  private printGraphHelp(): void {
    console.log();
    console.log(chalk.bold(`  ${product().cli} graph [repo] [flags]`));
    console.log();
    console.log(
      "  Derive & render the cross-service dependency graph from real repo signals",
    );
    console.log(
      "  (SDK imports, *_URL env vars, IaC refs, EventBridge rules). Defaults to the",
    );
    console.log("  cwd repo's neighborhood; pass [repo] or --all for more.");
    console.log();
    console.log(chalk.bold("  Flags:"));
    const row = (f: string, d: string) =>
      console.log(`    ${chalk.cyan(f.padEnd(22))}${d}`);
    row(
      "--all",
      "the full known-systems graph (not just the cwd neighborhood)",
    );
    row("-u, --up", "render nodes in start order (deps-first) — default");
    row("-d, --down", "render nodes in shutdown order (reverse)");
    row("--source=<s>", "derived | declared | union (default derived)");
    row("--kind=<k>", "all | hard | infra | http | event");
    row("--format=<f>", "text | json | dot (default text)");
    row(
      "--diff",
      `compare derived deps vs ${product().manifestYml} depends_on`,
    );
    row("--refresh", "ignore the per-repo cache and re-derive");
    row("-h, --help", "show this help");
    console.log();
  }

  private printUseModeHelp(mode: "dev-managed" | "managed"): void {
    const verb = mode === "dev-managed" ? "use-local" : `use-managed`;
    console.log(`\n  ${product().cli} ${verb} [repo]\n`);
    console.log(
      mode === "dev-managed"
        ? `  Point ${product().cli} at your LOCAL checkout (dev-managed) — defaults to the repo you're\n  in, or a named repo's sibling under repos_root.`
        : `  Switch the repo back to a MANAGED clone (${product().servicesDir}) — defaults to\n  the repo you're in, or a named repo.`,
    );
    console.log();
    console.log(chalk.bold("  Flags:"));
    const row = (f: string, d: string) =>
      console.log(`    ${chalk.cyan(f.padEnd(18))}${d}`);
    if (mode === "managed")
      row("--branch=<name>", "branch for the managed clone (default main)");
    row("-h, --help", "show this help");
    console.log();
  }

  protected printCommandHelp(command: string, sub?: string): void {
    const wsSub =
      command === "workspace"
        ? WORKSPACE_SUBCOMMANDS.find((c) => c.name === sub)
        : undefined;
    if (wsSub) {
      console.log(`\n  ${product().cli} workspace ${wsSub.usage}\n`);
      for (const line of wsSub.lines)
        console.log(`  ${line.replaceAll("{cli}", product().cli)}`);
      console.log();
      return;
    }
    switch (command) {
      case "up":
        return this.printUpHelp();
      case "graph":
        return this.printGraphHelp();
      case "use-local":
        return this.printUseModeHelp("dev-managed");
      case `use-managed`:
        return this.printUseModeHelp("managed");
      case "web":
        return displayWebHelp();
    }
    const entry = COMMAND_HELP[command === "applications" ? "apps" : command];
    if (!entry) {
      console.log(
        chalk.yellow(
          `\n  No detailed help for '${command}'. Run '${product().cli} --help' for the command list.\n`,
        ),
      );
      return;
    }
    console.log(`\n  ${product().cli} ${entry.usage}\n`);
    for (const line of entry.lines)
      console.log(`  ${line.replaceAll("{cli}", product().cli)}`.trimEnd());
    console.log();
  }

  protected displayHelp(): void {
    this.displayHelpBanner();
    console.log(`Set up by your agent: paste this into it:`);
    console.log(`  ${AGENT_SETUP_LINE}`);
    console.log();
    console.log("Usage:");
    console.log(`  ${product().cli} [command] [options]`);
    console.log("\nEnvironment commands:");
    console.log(
      "  up [repo] [-x] [-n]  Start the cwd (or named) repo's derived dependency closure",
    );
    console.log(
      "                       (default incl self · -x deps-only · -a all systems · -n dry-run · --plan · --manifest)",
    );
    console.log(
      "  down [repo]          Stop the derived closure cleanly (-a all systems · --manifest for legacy)",
    );
    console.log(
      "  restart [service...] Restart services (-A <app> for a whole application)",
    );
    console.log(
      "  status               Show service health for the view scope (-A <app>, --scope <ws>)",
    );
    console.log(
      "  apps                 Org > Application > Repo > Services (--json)",
    );
    console.log(
      "  logs [repo]          Tail a repo's local logs (offers to start it if down)",
    );
    console.log(
      "  graph [repo]         Derive & show the system dependency graph (--all, --diff, --format=)",
    );
    console.log("  services             List all registered services");
    console.log(
      "  use-local [repo]     Use your local checkout (dev-managed) — defaults to the cwd repo",
    );
    console.log(
      `  use-managed [repo]    Switch back to a managed clone — defaults to the cwd repo`,
    );
    console.log(
      "  register [path]      Register a repo in the service catalog",
    );
    console.log(
      "  repo add <path|url>  Add a repo with no prompts, never changing it (--sidecar, --dry-run, --json)",
    );
    console.log(
      "  repo detect <folder> Find the repos in a folder and suggest projects (--json)",
    );
    console.log(
      "  onboard status       What's set up, and the next step (--json)",
    );
    console.log(
      "  relocate <repo> <path>  Point a moved checkout's project entries at its new path",
    );
    console.log();
    console.log(
      "  setup [service...]   Run make setup for services (--plan: orgs + clone URLs, no changes)",
    );
    console.log("  sync [service...]    Check for updates and offer to pull");
    console.log(
      "  create <name> [dir]  Scaffold a new distribution of your own (--title, --cli, --env-prefix)",
    );
    console.log(
      "  mcp [--port <n>]     MCP server (stdio) for agents, over the running web server",
    );
    console.log(
      "  mcp --call <tool>    Call one MCP tool and print its result (--list: tool names)",
    );
    console.log(
      "  service install      Run the web UI as a launchd service (status, print, uninstall, help)",
    );
    console.log(
      "  theme add <repo>@<ref> Install a web UI theme (list, validate, remove)",
    );
    console.log(
      "  plugin list          Local and added plugins, checked (validate, add, update, remove)",
    );
    console.log(
      "  sessions start -w <ws> --name <n> -- <argv…>  A terminal that outlives the web server",
    );
    console.log(
      "  sessions list|attach|kill   List, attach to (ctrl-] detaches) or stop sessions",
    );
    console.log("  agents list -w <ws>  The project's agents");
    console.log(
      "  agents start -w <ws> --persona <p>  Run a persona in the project (stop, resume, rm, personas)",
    );
    console.log(
      "  usage agents|report      Agents' tokens and outcomes, from local transcripts (never sent)",
    );
    console.log(
      "  feedback                 Report an issue: shows exactly what is posted, then asks",
    );
    console.log(
      '  ask withdraw <id> --reason "…"  Withdraw a question settled elsewhere',
    );
    console.log();
    console.log(
      "  workspace list           List projects (active set + focus)",
    );
    console.log("  workspace activate <n>   Add project to the active set");
    console.log(
      "  workspace deactivate <n> Remove project from the active set",
    );
    console.log(
      "  workspace focus <n>      Focus an active project (the default)",
    );
    console.log("  workspace use <n>        Activate and focus a project");
    console.log("  workspace create [n]     Create a new project");
    console.log("  workspace delete <n>     Delete a project (keeps files)"); // words-ok: the command's own name
    console.log(
      "  workspace code [n]       Open project in VS Code (generates .code-workspace)",
    );
    console.log(
      "  org list [--org <id>]    List orgs: label, projects, default, warnings",
    );
    console.log("\nTest commands:");
    console.log(
      "  menu                 Open the interactive menu (pillar/module/env picker)",
    );
    console.log(
      "  run                  Run tests (interactive or with options)",
    );
    console.log("  view-results         View test results");
    console.log(
      `  web [up|down|restart]  Start, stop, or restart ${product().title} web`,
    );
    console.log("\nOptions:");
    console.log("  --help, -h             Show this help message");
    console.log("  --version, -v          Show version");
    console.log("  -w, --workspace <name> Use a project for this command only");
    console.log(
      "  -t, --tabs             Run up/restart commands in terminal tabs",
    );
    console.log("  --no-tabs              Force daemon mode for up/restart");
    console.log(
      "  --skip-secrets       Skip local secrets preflight for up/restart/logs",
    );
    console.log(
      "  --test-person          On a test bed only: act as the person (live checks)",
    );
    console.log("\nExamples:");
    console.log(`  ${product().cli} --help`);
    console.log(`  ${product().cli} web`);
    console.log(`  ${product().cli} web restart --no-open`);
    console.log(`  ${product().cli} web down`);
    console.log(`  ${product().cli} web --port 8080`);
    console.log(`  ${product().cli} up`);
    console.log(`  ${product().cli} up --skip-secrets`);
    console.log(`  ${product().cli} up -w feat-streaming shop/api`);
    console.log(`  ${product().cli} up --tabs shop/api`);
    console.log(`  ${product().cli} up shop/api tasks-runner`);
    console.log(`  ${product().cli} status`);
    console.log(`  ${product().cli} workspace use feat-streaming`);
    console.log();
  }

  protected displayVersion(): void {
    const root = getEngineRoot();
    let packageVersion = "?";
    try {
      const pkg = JSON.parse(
        fs.readFileSync(nodePath.join(root, "package.json"), "utf-8"),
      ) as { version?: unknown };
      if (typeof pkg.version === "string") packageVersion = pkg.version;
    } catch {
      /* empty */
    }

    let gitVersion = `v${packageVersion}`;
    try {
      if (!fs.existsSync(nodePath.join(root, ".git"))) throw new Error();
      gitVersion = execSync("git describe --tags --dirty --always", {
        cwd: root,
        stdio: ["ignore", "pipe", "ignore"],
        encoding: "utf-8",
      }).trim();
    } catch {
      /* empty */
    }

    console.log(`${product().title} v${packageVersion} (${gitVersion})`);
  }
}
