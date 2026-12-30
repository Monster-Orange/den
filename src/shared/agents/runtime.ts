import type { Helper, HelperReadOptions, HelperTranscript } from "./helpers.js";
import * as fs from "fs";
import * as path from "path";
import {
  getStrategy,
  registerStrategy,
  strategyIds,
  unregisterStrategy,
  type StrategyEntry,
} from "../strategies/registry.js";
import type { CatalogEntry } from "./catalog.js";
import type { HookCall } from "./guardrails/hook-call.js";
import type { AgentRecord } from "./records.js";
import type { Persona } from "./personas.js";
import type { BinSource, RuntimeCopy, RuntimeFind } from "./runtime-search.js";
import type { PermissionIntent } from "./permissions.js";
import type { RuntimeConversation } from "./conversations.js";

export const RUNTIME_KIND = "runtime";

export const DEFAULT_RUNTIME_ID = "den-claude";

export interface RuntimeDetect {
  available: boolean;
  version?: string;
  why?: string;
  path?: string;
  source?: BinSource;
  searched?: string[];
  quarantined?: true;
  others?: RuntimeCopy[];
}

export interface DetectOptions {
  bin?: unknown;
}

export interface AgentMcp {
  name: string;
  command: string[];
  env: Record<string, string>;
  scope: string;
  hub?: {
    name: string;
    url: string;
    headersHelper: string;
    allowTools?: boolean;
    loop?: string;
    inboxBase?: string;
  };
  extra?: { name: string; url: string; headersHelper?: string }[];
}

export interface LaunchInput {
  persona: Persona;
  workspace: { name: string; dir: string };
  agentId: string;
  worktree: string;
  model?: string;
  mcp: AgentMcp;
  filesDir: string;
  stateDir?: string;
  personConfigDir?: string;
  edgeKeyDirs?: string[];
  otherStateDirs?: string[];
  repoDirs?: string[];
  worktreeRepos?: string[];
  readGrants?: string[];
  playwrightAuthDir?: string;
  trailReadable?: boolean;
  testAnnounceDir?: string;
  installRegistryDir?: string;
  distConfigFile?: string;
  attention?: {
    base: string;
    call?: HookCall;
  };
  env: NodeJS.ProcessEnv;
  resumeToken?: string;
  bin?: string;
  subagentModel?: string;
  claudeAiConnectors?: boolean;
  apiOnly?: { rules: string; audit: string };
  envHold?: {
    on: boolean;
    hold: string[];
    allow: string[];
    own: string[];
    guard: boolean;
    mask?: string[];
  };
  rotateAfter?: number;
  permission?: PermissionIntent;
  allow?: string[];
  denToolsAllowed?: boolean;
  webUrl?: string | null;
  firstPrompt?: string;
  sessionLabel?: string;
  skillPacks?: { name: string; dir: string }[];
  hubSkills?: {
    plugins: { name: string; dir: string }[];
    withheld: {
      id: string;
      why: "code" | "uncovered" | "own_plugin" | "unreadable";
      file?: string;
      url?: string;
    }[];
  };
}

export interface LaunchOutput {
  argv: string[];
  env: Record<string, string>;
  files?: Record<string, string>;
  resumeToken?: string;
  warnings?: string[];
}

export type ResumeInput = LaunchInput;

export interface RuntimeModel {
  id: string;
  label: string;
  versions: string[];
  latest: string;
}

export interface RuntimePermissions {
  modes: Record<PermissionIntent, string>;
  commandRules: string[];
}

export interface Runtime {
  id: string;
  label?: string;
  vendor?: string;
  catalog?: CatalogEntry;
  denTools?: boolean;
  find?: RuntimeFind;
  detect(env?: NodeJS.ProcessEnv, opts?: DetectOptions): RuntimeDetect;
  firstPrompt?: boolean;
  models?(): RuntimeModel[];
  fullModel?: RegExp;
  permissions?: RuntimePermissions;
  launch(input: LaunchInput): LaunchOutput;
  resume?(input: ResumeInput): Omit<LaunchOutput, "resumeToken"> | null;
  conversationExists?(token: string, env?: NodeJS.ProcessEnv): boolean;
  listSessions?(
    scope: string | { under: string[]; exact?: string[] },
    env?: NodeJS.ProcessEnv,
  ): RuntimeConversation[];
  listSessionsWhere?(
    accept: (cwd: string) => boolean,
    env?: NodeJS.ProcessEnv,
  ): RuntimeConversation[];
  openPid?(
    token: string,
    env?: NodeJS.ProcessEnv,
    exclude?: readonly number[],
  ): number | null;
  openPids?(
    env?: NodeJS.ProcessEnv,
    exclude?: readonly number[],
  ): Map<string, number>;
  conversationCwd?(token: string, env?: NodeJS.ProcessEnv): string | null;
  turnBusy?(
    token: string,
    env?: NodeJS.ProcessEnv,
    opts?: { readMaxBytes?: number; since?: number },
  ): boolean | null;
  jobPattern?: RegExp;
  lastPrompt?(
    token: string,
    env?: NodeJS.ProcessEnv,
    opts?: { readMaxBytes?: number },
  ): { text: string; at?: string } | null;
  launchFailures?: { noConversation?: RegExp; idInUse?: RegExp };
  trustPrompt?: import("./trust-prompt.js").TrustPrompt;
  permissionPrompt?: import("./trust-prompt.js").ScreenPrompt;
  inputPrompt?: import("./trust-prompt.js").InputPrompt;
  sessionName?(rec: AgentRecord, env?: NodeJS.ProcessEnv): string | null;
  compactions?(
    rec: AgentRecord,
    env?: NodeJS.ProcessEnv,
    opts?: { readMaxBytes?: number },
  ): import("./transcript-follow.js").Compaction[] | null;
  contextTokens?(
    rec: AgentRecord,
    env?: NodeJS.ProcessEnv,
    opts?: { readMaxBytes?: number },
  ): number | null;
  createdPrs?(
    rec: AgentRecord,
    env?: NodeJS.ProcessEnv,
    opts?: { readMaxBytes?: number },
  ): { urls: string[]; trees: string[] } | null;
  startTokens?(
    rec: AgentRecord,
    env?: NodeJS.ProcessEnv,
    opts?: { readMaxBytes?: number },
  ): number | null;
  instructionFiles?(
    cwd: string,
    env?: NodeJS.ProcessEnv,
  ): import("./context-watch.js").InstructionFile[];
  helpers?(rec: AgentRecord, opts?: HelperReadOptions): Helper[];
  helpersStamp?(rec: AgentRecord, env?: NodeJS.ProcessEnv): string;
  conversationFile?(rec: AgentRecord, env?: NodeJS.ProcessEnv): string | null;
  helperTranscript?(
    rec: AgentRecord,
    id: string,
    opts?: HelperReadOptions,
  ): HelperTranscript | null;
  approvals?: "terminal" | "hook";
  envPassthrough?: readonly string[];
  scrubEnv: readonly string[];
  launchEnv?: readonly string[];
  signInTokenEnv?: string;
  subagentModel?: boolean;
  reloadsToolsInPlace?: boolean;
}

export class LaunchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LaunchError";
  }
}

export function unregisterRuntime(id: string): void {
  unregisterStrategy(RUNTIME_KIND, id);
}

export function registerRuntime(rt: Runtime): void {
  const entry: StrategyEntry<typeof RUNTIME_KIND, Runtime> = {
    id: rt.id,
    kind: RUNTIME_KIND,
    detect(env) {
      const d = rt.detect(env);
      if (!d.available)
        return { available: false, reason: d.why ?? "unavailable" };
      return d.version
        ? { available: true, reason: `version ${d.version}` }
        : { available: true };
    },
    capabilities: rt,
  };
  registerStrategy(entry);
}

export function getRuntime(id: string): Runtime | undefined {
  return getStrategy<typeof RUNTIME_KIND, Runtime>(RUNTIME_KIND, id)
    ?.capabilities;
}

export function runtimeIds(): string[] {
  return strategyIds(RUNTIME_KIND);
}

export function allScrubEnv(): string[] {
  return [
    ...new Set(runtimeIds().flatMap((id) => getRuntime(id)?.scrubEnv ?? [])),
  ];
}

export function whichBin(
  bin: string,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const file = path.join(dir, bin);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      /* empty */
    }
  }
  return null;
}

export function mcpConfigJson(mcp: AgentMcp): string {
  const [command, ...args] = mcp.command;
  return (
    JSON.stringify(
      {
        mcpServers: {
          [mcp.name]: {
            command,
            args,
            ...(Object.keys(mcp.env).length ? { env: mcp.env } : {}),
          },
          ...(mcp.hub && mcp.hub.name !== mcp.name
            ? {
                [mcp.hub.name]: {
                  type: "http",
                  url: mcp.hub.url,
                  headersHelper: mcp.hub.headersHelper,
                },
              }
            : {}),
          ...Object.fromEntries(
            (mcp.extra ?? [])
              .filter((x) => x.name !== mcp.name && x.name !== mcp.hub?.name)
              .map((x) => [
                x.name,
                {
                  type: "http",
                  url: x.url,
                  ...(x.headersHelper
                    ? { headersHelper: x.headersHelper }
                    : {}),
                },
              ]),
          ),
        },
      },
      null,
      2,
    ) + "\n"
  );
}

export function mcpConfigPath(input: Pick<LaunchInput, "filesDir">): string {
  return path.join(input.filesDir, "mcp.json");
}
