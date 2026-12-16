import { HANDOFF_QUEUE_MINUTES_DEFAULT } from "../../../../src/shared/den-config.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { connectHost } from "../../../../src/sessions/client.js";
import { SessionHost } from "../../../../src/sessions/host.js";
import { sessionPaths } from "../../../../src/sessions/paths.js";
import type { PtyFactory } from "../../../../src/sessions/pty.js";
import {
  SHELL_PATH_TIMEOUT,
  type ResolvedAgentsConfig,
} from "../../../../src/shared/den-config.js";
import { validateCatalog } from "../../../../src/shared/agents/catalog.js";
import type { AgentsDeps } from "../../../../src/ui/cli/agents-command.js";
import {
  scriptedFactory,
  type ScriptedPty,
} from "../../sessions/helpers/fake-pty.js";
import {
  CAME_WITH_DEN_SOURCE,
  cameWithDenDir,
} from "../../../../src/shared/agents/came-with-den.js";

export interface Rig {
  dir: string;
  stateDir: string;
  deps: AgentsDeps;
  made: ScriptedPty[];
  pty: { available: true; factory: PtyFactory };
  out: string[];
  err: string[];
  ran: string;
  claude: string;
  wsDir: (ws: string) => string;
  config: ResolvedAgentsConfig;
  runtimeBins: Record<string, unknown>;
  wsBins: Record<string, Record<string, unknown>>;
  wsPermission: Record<string, unknown>;
  userCatalog: unknown;
  restartHost(): Promise<void>;
}

const tmps: string[] = [];
const hosts: SessionHost[] = [];

export async function cleanupRigs(): Promise<void> {
  await cleanupRigsAfter();
}

export async function cleanupRigsAfter(
  settled?: () => Promise<void>,
): Promise<void> {
  for (const h of hosts.splice(0)) await h.close();
  await settled?.();
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
}

export const CLAUDE_SHIM = (
  ran: string,
  version = "9.9.9",
  modes: string[] | null = [
    "acceptEdits",
    "auto",
    "bypassPermissions",
    "manual",
    "dontAsk",
    "plan",
  ],
) =>
  `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version} (Claude Code)"; exit 0; fi\n` +
  (modes
    ? `if [ "$1" = "--help" ]; then printf '%s\\n' 'Options:' '  --permission-mode <mode>   Permission mode to use for the session' '                             (choices: ${modes.map((m) => `"${m}"`).join(", ")})' '  --plugin-dir <path>        Load plugins'; exit 0; fi\n`
    : "") +
  `echo "$@" >> "${ran}"\nexit 1\n`;

export const DEN_BASE = "http://localhost:4100";

export function keptPersonas(stateDir: string): void {
  fs.cpSync(CAME_WITH_DEN_SOURCE, cameWithDenDir(stateDir), {
    recursive: true,
  });
  fs.writeFileSync(path.join(stateDir, "came-with-den.json"), "{}\n");
}

export async function rig(over: Partial<AgentsDeps> = {}): Promise<Rig> {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-agents-")),
  );
  tmps.push(dir);
  const stateDir = path.join(dir, "state");
  fs.mkdirSync(stateDir);
  keptPersonas(stateDir);
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const ran = path.join(dir, "claude-ran");
  const claude = path.join(bin, "claude");
  fs.writeFileSync(claude, CLAUDE_SHIM(ran), { mode: 0o755 });
  const wsDir = (ws: string) => path.join(dir, "workspaces", ws);
  for (const ws of ["north", "south"])
    fs.mkdirSync(wsDir(ws), { recursive: true });

  const { factory: raw, made } = scriptedFactory();
  const factory: PtyFactory = (file, args, opts) => {
    const p = raw(file, args, opts) as ScriptedPty;
    const put = p.write.bind(p);
    p.write = (b: Buffer) => {
      put(b);
      const esc = String.fromCharCode(27);
      const t = b
        .toString()
        .split(`${esc}[200~`)
        .join("")
        .split(`${esc}[201~`)
        .join("")
        .split(`${esc}\r`)
        .join("\r\n")
        .split("\\\r")
        .join("\r\n");
      p.emit(t === "\r" ? "\r\n> " : t);
    };
    return p;
  };
  const load: { available: true; factory: PtyFactory } = {
    available: true,
    factory,
  };
  const newHost = async () => {
    const h = new SessionHost({
      stateDir,
      pty: () => load,
      flushMs: 0,
      log: () => undefined,
    });
    hosts.push(h);
    await h.listen();
    return h;
  };
  let h = await newHost();

  const r: Rig = {
    dir,
    stateDir,
    made,
    pty: load,
    out: [],
    err: [],
    ran,
    claude,
    wsDir,
    config: {
      maxConcurrent: 4,
      maxPerProject: 0,
      restartWaitMs: 120 * 60_000,
      unaskedExitWindowMs: 10 * 60_000,
      handoffQueueMs: HANDOFF_QUEUE_MINUTES_DEFAULT * 60_000,
      personaPacks: [],
      agents: {},
      runtimeCatalog: [],
    },
    runtimeBins: {},
    wsBins: {},
    wsPermission: {},
    userCatalog: undefined,
    deps: {},
    async restartHost() {
      await h.close();
      hosts.splice(hosts.indexOf(h), 1);
      h = await newHost();
    },
  };
  r.deps = {
    dist: "acme",
    cli: "acme",
    connect: () => connectHost(sessionPaths(stateDir).socket),
    pty: () => load,
    workspaceExists: (ws) => ["north", "south"].includes(ws),
    maxConcurrent: () => r.config.maxConcurrent,
    agentsConfig: () => r.config,
    forgetSandbox: () => {},
    agentSandbox: (argv) => ({ applied: true, argv, env: {} }),
    sessionTmp: () => undefined,
    distRoot: () => dir,
    stateDir: () => stateDir,
    workspaceDir: wsDir,
    workspaceNames: () => ["north", "south"],
    mcpServer: () => ({
      command: "/dist/bin/acme",
      env: { PATH: "/usr/bin:/bin" },
    }),
    invokeCwd: () => dir,
    hub: async () => null,
    hubProblem: () => null,
    webUrl: () => null,
    processes: () => [],
    workspaceRepos: () => [],
    workspaceMcpServers: () => undefined,
    workspaceHubLoop: () => undefined,
    denBase: () => DEN_BASE,
    server: async () => null,
    exitWatchMs: 0,
    stopWaitMs: 0,
    shellPathTimeoutSeconds: () => SHELL_PATH_TIMEOUT.default,
    runtimeBin: (id) => r.runtimeBins[id],
    workspaceRuntimeBin: (ws, id) => r.wsBins[ws]?.[id],
    workspacePermission: (ws) => r.wsPermission[ws],
    saveWorkspacePermission: (ws, intent) => {
      if (intent === null) delete r.wsPermission[ws];
      else r.wsPermission[ws] = intent;
    },
    userCatalog: (taken) =>
      validateCatalog(
        r.userCatalog,
        "agents.runtime_catalog (user.yml)",
        taken,
      ),
    saveRuntimeBin: (scope, ws, id, bin) => {
      if (scope === "workspace" && ws) {
        r.wsBins[ws] ??= {};
        if (bin === null) delete r.wsBins[ws][id];
        else r.wsBins[ws][id] = bin;
      } else if (bin === null) delete r.runtimeBins[id];
      else r.runtimeBins[id] = bin;
    },
    userConfigFile: () => path.join(dir, "config", "local", "user.yml"),
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: "/home/someone",
      DEN_GATE_DIR: path.join(dir, "gate-slots"),
      SOME_TOKEN: "secret-value-123",
    },
    out: (l) => r.out.push(l),
    err: (l) => r.err.push(l),
    ...over,
  };
  return r;
}

export const settle = (ms = 100) =>
  new Promise<void>((res) => setTimeout(res, ms));
