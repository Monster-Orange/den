import { product } from "../../shared/product.js";
export type CommandName =
  | "run"
  | "menu"
  | "view-results"
  | "web"
  | "up"
  | "down"
  | "restart"
  | "status"
  | "logs"
  | "services"
  | "graph"
  | "register"
  | "relocate"
  | "use-local"
  | "use-managed"
  | "setup"
  | "workspace"
  | "sync"
  | "init"
  | "validate"
  | "create"
  | "local-dev"
  | "config"
  | "--help"
  | "-h"
  | "--version"
  | "-v";

export interface ParsedCliArgs {
  command?: string;
  args: string[];
  flags: {
    workspace?: string;
    forceTabs?: boolean;
    skipSecrets?: boolean;
    testPerson?: boolean;
  };
}

const WORKSPACE_MUTATION_COMMANDS = new Set(["up", "down", "restart"]);

const WORKSPACE_READ_COMMANDS = new Set([
  "status",
  "logs",
  "services",
  "graph",
  "stack",
]);

const WORKSPACE_EDIT_COMMANDS = new Set(["register", "relocate"]);

const WORKSPACE_COMMANDS = new Set([
  ...WORKSPACE_MUTATION_COMMANDS,
  ...WORKSPACE_READ_COMMANDS,
  ...WORKSPACE_EDIT_COMMANDS,
]);

const OWN_WORKSPACE_FLAG_COMMANDS = new Set([
  "setup",
  "mcp",
  "sessions",
  "agents",
  "repo",
]);

export function workspaceFlagRequiresActive(command: string): boolean {
  return WORKSPACE_MUTATION_COMMANDS.has(command);
}
const TAB_COMMANDS = new Set(["up", "restart"]);
const SKIP_SECRETS_COMMANDS = new Set(["up", "restart", "logs"]);

function consumeFlagValue(raw: string[], index: number, flag: string): string {
  const value = raw[index + 1];
  if (!value || value.startsWith("-")) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

function applyFlag(
  raw: string[],
  index: number,
  flags: ParsedCliArgs["flags"],
): number | null {
  const token = raw[index];
  const eq = token.indexOf("=");
  const name = eq === -1 ? token : token.slice(0, eq);
  if (name === "-w" || name === "--workspace") {
    if (eq !== -1) {
      const value = token.slice(eq + 1);
      if (!value) {
        throw new Error(`${name} requires a value`);
      }
      flags.workspace = value;
      return index + 1;
    }
    flags.workspace = consumeFlagValue(raw, index, token);
    return index + 2;
  }
  if (token === "-t" || token === "--tabs") {
    flags.forceTabs = true;
    return index + 1;
  }
  if (token === "--no-tabs") {
    flags.forceTabs = false;
    return index + 1;
  }
  if (token === "--skip-secrets") {
    flags.skipSecrets = true;
    return index + 1;
  }
  if (token === "--test-person") {
    flags.testPerson = true;
    return index + 1;
  }
  return null;
}

function validateFlagScopes(parsed: ParsedCliArgs): void {
  const command = parsed.command;
  if (!command) {
    if (
      parsed.flags.workspace ||
      parsed.flags.forceTabs !== undefined ||
      parsed.flags.skipSecrets ||
      parsed.flags.testPerson
    ) {
      throw new Error("Global flags require a command");
    }
    return;
  }

  if (parsed.flags.workspace && !WORKSPACE_COMMANDS.has(command)) {
    if (command === "workspace") {
      throw new Error(
        `-w/--workspace is not valid with project mutations; use \`${product().cli} workspace use <name>\` instead`,
      );
    }
    throw new Error(`-w/--workspace is not valid with ${command}`);
  }
  if (parsed.flags.forceTabs !== undefined && !TAB_COMMANDS.has(command)) {
    throw new Error(`--tabs/--no-tabs is not valid with ${command}`);
  }
  if (parsed.flags.skipSecrets && !SKIP_SECRETS_COMMANDS.has(command)) {
    throw new Error(`--skip-secrets is not valid with ${command}`);
  }
}

export const SUBCOMMAND_OWN_HELP: Readonly<Record<string, readonly string[]>> =
  {
    web: [
      "token",
      "login",
      "sessions",
      "logout",
      "owner",
      "approve",
      "claim-link",
      "url",
      "fixture-person",
      "fixture-login",
    ],
    mcp: ["connect", "disconnect", "clients", "config"],
    repo: ["add"],
  };

export function ownsSubcommandHelp(
  command: string,
  sub: string | undefined,
): boolean {
  return !!sub && (SUBCOMMAND_OWN_HELP[command] ?? []).includes(sub);
}

const COMMAND_FLAGS: Record<string, readonly string[]> = {
  up: [
    "--manifest",
    "--no-derive",
    "-x",
    "--exclude",
    "-a",
    "--all",
    "-n",
    "--dry-run",
    "--plan",
    "--pull",
    "-A",
    "--app",
    "--json",
  ],
  down: [
    "--json",
    "--manifest",
    "--no-derive",
    "-a",
    "--all",
    "-n",
    "--dry-run",
    "-f",
    "--force",
    "-A",
    "--app",
    "--with-deps",
  ],
  restart: ["-A", "--app", "-n", "--dry-run"],
  logs: [],
  setup: ["-f", "--force", "--plan", "-w", "--workspace", "--all-active"],
  sync: [],
  edge: ["--take-over", "--rotate-proof", "--for", "--json"],
};

export function unknownCommandFlags(command: string, args: string[]): string[] {
  const allowed = COMMAND_FLAGS[command];
  if (!allowed) return [];
  const end = args.indexOf("--");
  const own = end === -1 ? args : args.slice(0, end);
  return own.filter(
    (a) =>
      a.startsWith("-") &&
      !allowed.includes(a) &&
      !(allowed.includes("--app") && a.startsWith("--app=")) &&
      !(allowed.includes("--for") && a.startsWith("--for=")) &&
      !(allowed.includes("--workspace") && /^(-w|--workspace)=/.test(a)),
  );
}

export function parseCliArgs(raw: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = { args: [], flags: {} };
  let i = 0;
  let passthrough = false;

  while (i < raw.length) {
    const token = raw[i];

    if (passthrough) {
      parsed.args.push(token);
      i += 1;
      continue;
    }

    if (token === "--") {
      passthrough = true;
      parsed.args.push(token);
      i += 1;
      continue;
    }

    if (
      parsed.command &&
      OWN_WORKSPACE_FLAG_COMMANDS.has(parsed.command) &&
      /^(-w|--workspace)(=|$)/.test(token)
    ) {
      parsed.args.push(token);
      i += 1;
      continue;
    }

    const nextIndex = applyFlag(raw, i, parsed.flags);
    if (nextIndex !== null) {
      i = nextIndex;
      continue;
    }

    if (!parsed.command) {
      parsed.command = token;
    } else {
      parsed.args.push(token);
    }
    i += 1;
  }

  validateFlagScopes(parsed);
  return parsed;
}

export function takeWorkspaceFlags(args: readonly string[]): {
  workspaces: string[];
  rest: string[];
} {
  const workspaces: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const m = /^(-w|--workspace)(?:=(.*))?$/.exec(a);
    if (!m) {
      rest.push(a);
      continue;
    }
    if (m[2] !== undefined) {
      if (!m[2]) throw new Error(`${m[1]} requires a value`);
      workspaces.push(m[2]);
      continue;
    }
    workspaces.push(consumeFlagValue([...args], i, m[1]));
    i++;
  }
  return { workspaces, rest };
}
