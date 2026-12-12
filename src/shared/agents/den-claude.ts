import {
  helpersDir,
  readClaudeHelperTranscript,
  readClaudeHelpers,
} from "./claude-helpers.js";
import { sortHelpers, type Helper } from "./helpers.js";
import type { AgentRecord } from "./records.js";
import { spawnSync } from "child_process";
import { randomUUID } from "crypto";
import * as fs from "fs";
import * as path from "path";
import {
  DEFAULT_MCP_ACTIONS,
  MCP_ACTIONS,
  configuredRuntimeBin,
} from "../den-config.js";
import { serviceVerbRules } from "../mcp-actions.js";
import { rolePrompt } from "./personas.js";
import { LOST_FILE } from "./guardrails/lost-marks.js";
import {
  HOOK_CALL_DEFAULT,
  hookCallBudgetSeconds,
} from "./guardrails/hook-call.js";
import { HUB_PROMPT_LINE } from "../../hub-link/hub.js";
import {
  apiOnlyHooks,
  attentionHooks,
  subagentHooks,
  widenHookTimeouts,
  GUARDRAILS_DIR,
  guardrailHooks,
  hookCommands,
  mergeHooks,
  envGuardHooks,
  withEnvMask,
  withoutEnvGuard,
  sandboxRefusalHooks,
  type GateRouteArgs,
} from "./guardrails.js";
import { ENV_HOLD_FILE, envHoldScript } from "./env-hold.js";
import { DEFAULT_ROTATE } from "./rotation.js";
import { idsInNames } from "./handback.js";
import { isServerScope } from "./server-agent.js";
import { product } from "../product.js";
import { statSettled } from "../stat-settled.js";
import { distributionBin, shellQuote } from "../cli-command.js";
import { getDistRoot, getEngineRoot } from "../paths.js";
import { gateDir } from "../../gate/store.js";
import {
  AUDIT_FILE,
  AUDIT_SET_ASIDE_DIR,
} from "../../logs-audit/audit-file.js";
import {
  LaunchError,
  mcpConfigJson,
  mcpConfigPath,
  type DetectOptions,
  type LaunchInput,
  type LaunchOutput,
  type Runtime,
  type RuntimeDetect,
  type RuntimeModel,
  type RuntimePermissions,
} from "./runtime.js";
import { PERMISSION_INTENTS, type PermissionIntent } from "./permissions.js";
import { builtinEntry } from "./catalog.js";
import { catalogFind } from "./catalog-runtime.js";
import {
  isQuarantined,
  locateRuntime,
  type RuntimeFind,
} from "./runtime-search.js";
import { claudeProjectsDir } from "../usage/paths.js";
import {
  cleanName,
  transcriptReads,
  transcriptTitle,
} from "./transcript-follow.js";
import { instructionFiles } from "./context-watch.js";
import {
  claudeConversations,
  claudeConversationsWhere,
  transcriptBusy,
  lastPrompt,
  transcriptSummary,
  TURN_READ_MAX_BYTES,
} from "./conversations.js";
import { claudeOpenPid, claudeOpenPids } from "./open-check.js";
import { REPO_SECRETS_FILE } from "../../secrets/credential-paths.js";

export function unquoteTitle(name: string | null): string | null {
  if (!name || name.length < 2) return name;
  const q = name[0];
  if ((q !== '"' && q !== "'") || name[name.length - 1] !== q) return name;
  return cleanName(name.slice(1, -1));
}

export const DEN_CLAUDE_ID = "den-claude";
const BIN = "claude";

export const DEN_CLAUDE_CATALOG = builtinEntry(DEN_CLAUDE_ID)!;
export const DEN_CLAUDE_FIND: RuntimeFind = catalogFind(DEN_CLAUDE_CATALOG);
const PACKAGE = "@anthropic-ai/claude-code";
const SEMVER = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

export const PERMISSION_MODES = [
  "default",
  "acceptEdits",
  "auto",
  "plan",
  "bypassPermissions",
] as const;
export const DEFAULT_PERMISSION_MODE = "default";

export const INTENT_MODE: Record<PermissionIntent, string> = {
  ask: "default",
  edits: "acceptEdits",
  auto: "auto",
  all: "bypassPermissions",
};

export const COMMAND_RULES = ["Bash({c})", "Bash({c} *)"];

export const DEN_CLAUDE_PERMISSIONS: RuntimePermissions = {
  modes: {
    ask: "--permission-mode default: asks before edits and commands",
    edits:
      "--permission-mode acceptEdits: file edits run without asking; commands ask",
    auto: "--permission-mode auto: Claude Code's own check runs routine actions and blocks risky ones, without asking",
    all: "--permission-mode bypassPermissions: nothing asks",
  },
  commandRules: COMMAND_RULES,
};

export function denToolRules(server: string): {
  allow: string[];
  ask: string[];
} {
  return {
    allow: [`mcp__${server}`, `mcp__${server}__*`],
    ask: MCP_ACTIONS.filter((a) => !DEFAULT_MCP_ACTIONS.includes(a)).map(
      (a) => `mcp__${server}__${a}`,
    ),
  };
}

export function allowRules(commands: readonly string[]): string[] {
  return commands.flatMap((c) =>
    COMMAND_RULES.map((r) => r.split("{c}").join(c)),
  );
}

export const DEN_CLAUDE_FULL_MODEL = /^claude-[a-z0-9][a-z0-9.-]{0,63}$/;

export const DEN_CLAUDE_MODELS: readonly RuntimeModel[] = [
  {
    id: "opus",
    label: "Opus",
    versions: [
      "claude-opus-5-5",
      "claude-opus-5",
      "claude-opus-4-8",
      "claude-opus-4-7",
      "claude-opus-4-6",
    ],
    latest: "claude-opus-5-5",
  },
  {
    id: "sonnet",
    label: "Sonnet",
    versions: ["claude-sonnet-5-5", "claude-sonnet-5", "claude-sonnet-4-6"],
    latest: "claude-sonnet-5-5",
  },
  {
    id: "haiku",
    label: "Haiku",
    versions: ["claude-haiku-5-5", "claude-haiku-4-5"],
    latest: "claude-haiku-5-5",
  },
];

function permissionMode(input: LaunchInput): string {
  if (input.permission) return INTENT_MODE[input.permission];
  const m = input.persona.permissionMode ?? DEFAULT_PERMISSION_MODE;
  if ((PERMISSION_INTENTS as readonly string[]).includes(m))
    return INTENT_MODE[m as PermissionIntent];
  if (!(PERMISSION_MODES as readonly string[]).includes(m))
    throw new LaunchError(
      `${input.persona.source}: permission_mode "${m.replace(/[^\x20-\x7e]/g, "?").slice(0, 40)}" must be one of ${[...new Set([...PERMISSION_INTENTS, ...PERMISSION_MODES])].join(", ")}`,
    );
  return m;
}

export function permissionModesOf(
  bin: string,
  env: NodeJS.ProcessEnv = process.env,
): string[] | null {
  if (isQuarantined(bin)) return null;
  let key: string;
  let st: fs.Stats;
  try {
    const real = fs.realpathSync(bin);
    st = fs.statSync(real);
    key = `${real}\0${st.ino}\0${st.size}\0${st.mtimeMs}\0${st.ctimeMs}`;
  } catch {
    return null;
  }
  const hit = helpModes.get(key);
  if (hit && statSettled(st, hit.readAt)) return hit.modes;
  const readAt = Date.now();
  let modes: string[] | null = null;
  try {
    const r = spawnSync(bin, ["--help"], {
      env,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: HELP_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    });
    if (r.status === 0) modes = parseModes(r.stdout ?? "");
  } catch {
    modes = null;
  }
  helpModes.set(key, { modes, readAt });
  return modes;
}

const HELP_TIMEOUT_MS = 10_000;
const helpModes = new Map<string, { modes: string[] | null; readAt: number }>();

export function clearPermissionModesCache(): void {
  helpModes.clear();
}

export function parseModes(help: string): string[] | null {
  const at = help.indexOf("--permission-mode");
  if (at < 0) return null;
  const rest = help.slice(at);
  const next = rest.slice(1).search(/\n\s*-/);
  const entry = next < 0 ? rest : rest.slice(0, next + 1);
  const m = /choices:\s*([^)]*)\)/.exec(entry);
  if (!m) return null;
  const modes = [...m[1].matchAll(/"([A-Za-z]+)"/g)].map((x) => x[1]);
  return modes.length ? modes : null;
}

function modeCheck(input: LaunchInput, bin: string): string[] {
  if (permissionMode(input) !== "auto") return [];
  const modes = permissionModesOf(bin, input.env ?? process.env);
  if (modes === null)
    return [
      `⚠ couldn't read the permission modes ${bin} takes: if it has no auto mode, it will refuse to start`,
    ];
  if (!modes.includes("auto")) {
    const v = installedVersion(bin);
    throw new LaunchError(
      `${DEN_CLAUDE_ID}: this Claude Code${v ? ` (${v})` : ""} has no auto permission mode (it takes ${modes.join(", ")}). Update Claude Code, or start the agent with another mode.`,
    );
  }
  return [];
}

export function installedVersion(bin: string): string | undefined {
  let real: string;
  try {
    real = fs.realpathSync(bin);
  } catch {
    return undefined;
  }
  if (SEMVER.test(path.basename(real))) return path.basename(real);
  for (let dir = path.dirname(real), i = 0; i < 6; i++) {
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(dir, "package.json"), "utf-8"),
      ) as { name?: unknown; version?: unknown };
      if (pkg.name === PACKAGE && typeof pkg.version === "string")
        return pkg.version;
    } catch {
      /* empty */
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return undefined;
}

function detect(
  env: NodeJS.ProcessEnv = process.env,
  opts: DetectOptions = {},
): RuntimeDetect {
  const setting =
    opts.bin === undefined ? configuredRuntimeBin(DEN_CLAUDE_ID) : opts.bin;
  const found = locateRuntime(DEN_CLAUDE_ID, DEN_CLAUDE_FIND, env, setting);
  if (!found.available || !found.path)
    return {
      available: false,
      why: found.why ?? `${BIN} not found`,
      ...(found.source ? { source: found.source } : {}),
      searched: found.searched,
    };
  const version = installedVersion(found.path);
  return {
    available: true,
    ...(version ? { version } : {}),
    path: found.path,
    ...(found.source ? { source: found.source } : {}),
    ...(found.quarantined ? { quarantined: true as const } : {}),
    ...(found.others ? { others: found.others } : {}),
    searched: found.searched,
  };
}

export function stateDirDenyRules(
  stateDir: string,
  home?: string,
  o: { trailReadable?: boolean } = {},
): string[] {
  const abs = path.resolve(stateDir);
  const secret = path.join(abs, "web.secret");
  const sessions = path.join(abs, "sessions");
  const spellings = (p: string) => shellSpellings(p, home);
  const fixtureKey = path.join(abs, "fixture-person.key");
  const sessionsLock = path.join(abs, "web-sessions.lock");
  const trailRead = o.trailReadable === true;
  const trail = path.join(abs, AUDIT_FILE);
  const files = STATE_CREDENTIAL_FILES.map((f) => path.join(abs, f));
  const dirs = STATE_CREDENTIAL_DIRS.map((d) => path.join(abs, d));
  const targets = [
    ...spellings(secret).map((p) => `${p}*`),
    ...spellings(sessions).map((p) => `${p}/*`),
    ...spellings(fixtureKey).map((p) => `${p}*`),
    ...spellings(sessionsLock).map((p) => `${p}*`),
    ...(trailRead ? [] : spellings(trail).map((p) => `${p}*`)),
    ...files.flatMap((f) => spellings(f).map((p) => `${p}*`)),
    ...dirs.flatMap((d) => spellings(d).map((p) => `${p}/*`)),
  ];
  return [
    `Read(/${secret})`,
    `Read(/${sessions}/**)`,
    `Read(/${fixtureKey})`,
    `Edit(/${fixtureKey})`,
    `Read(/${sessionsLock})`,
    `Edit(/${sessionsLock})`,
    ...(trailRead ? [] : [`Read(/${trail})`]),
    `Edit(/${trail})`,
    ...files.map((f) => `Read(/${f})`),
    ...files.map((f) => `Read(/${f}*)`),
    ...dirs.map((d) => `Read(/${d}/**)`),
    ...targets.map((t) => `Bash(*${t})`),
    ...BASH_READERS.flatMap((r) => targets.map((t) => `Bash(${r} *${t})`)),
    `Bash(cat ${secret}:*)`,
    `Bash(cat ${sessions}/:*)`,
    ...SIGN_IN_DENY_RULES,
  ];
}

export function otherStateDirRules(
  stateDir: string,
  home: string | undefined,
  keep: readonly string[],
): string[] {
  const abs = path.resolve(stateDir);
  const holdsOwn = keep.some((k) => {
    const r = path.resolve(k);
    return r === abs || r.startsWith(abs + path.sep);
  });
  if (holdsOwn) return stateDirDenyRules(stateDir, home);
  return [
    `Read(/${abs}/**)`,
    `Edit(/${abs}/**)`,
    ...shellSpellings(abs, home).map((s) => `Bash(*${s}/*)`),
  ];
}

export const STATE_CREDENTIAL_FILES: readonly string[] = [
  "actor-tokens.json",
  "push-vapid.json",
  "push-subscriptions.json",
  "web-sessions.json",
  "test-install.created",
  "embed/server-keys.json",
  "gate/runner-tokens.json",
];

export const STATE_CREDENTIAL_DIRS: readonly string[] = [
  "actor-token",
  "hub",
  AUDIT_SET_ASIDE_DIR,
];

export function readRulesCover(
  rules: readonly string[],
  file: string,
): boolean {
  return rules
    .filter((r) => r.startsWith("Read(/") && r.endsWith(")"))
    .map((r) => r.slice("Read(/".length, -1))
    .some((g) => {
      const under = g.endsWith("/**");
      const re = new RegExp(
        "^" +
          (under ? g.slice(0, -3) : g)
            .split("*")
            .map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join("[^/]*") +
          (under ? "/.+" : "") +
          "$",
      );
      return re.test(file);
    });
}

export function bothSpellings(p: string): string[] {
  const given = path.resolve(p);
  let real = given;
  try {
    real = fs.realpathSync(given);
  } catch {
    /* empty */
  }
  return real === given ? [given] : [given, real];
}

export function credentialDirRules(
  dirs: readonly string[],
  home?: string,
): string[] {
  const abs = dirs.map((d) => path.resolve(d));
  const targets = abs.flatMap((d) =>
    shellSpellings(d, home).map((p) => `${p}/*`),
  );
  return [
    ...abs.map((d) => `Read(/${d}/**)`),
    ...abs.map((d) => `Edit(/${d}/**)`),
    ...targets.map((t) => `Bash(*${t})`),
    ...BASH_READERS.flatMap((r) => targets.map((t) => `Bash(${r} *${t})`)),
  ];
}

export function repoSecretDenyRules(
  repoDirs: readonly string[],
  authDirs: readonly string[],
  home?: string,
): string[] {
  const files = [...new Set(repoDirs.map((d) => path.resolve(d)))].map((d) =>
    path.join(d, REPO_SECRETS_FILE),
  );
  const targets = files.flatMap((f) =>
    shellSpellings(f, home).map((p) => `${p}*`),
  );
  return [
    `Read(**/${REPO_SECRETS_FILE}*)`,
    `Edit(**/${REPO_SECRETS_FILE}*)`,
    `Bash(*${REPO_SECRETS_FILE}*)`,
    ...files.map((f) => `Read(/${f}*)`),
    ...files.map((f) => `Edit(/${f}*)`),
    ...targets.map((t) => `Bash(*${t})`),
    ...BASH_READERS.flatMap((r) => targets.map((t) => `Bash(${r} *${t})`)),
    ...(authDirs.length ? credentialDirRules(authDirs, home) : []),
  ];
}

export function announceDirDenyRules(dir: string, home?: string): string[] {
  const abs = path.resolve(dir);
  const targets = shellSpellings(abs, home).map((p) => `${p}*`);
  return [
    `Read(/${abs}/**)`,
    `Edit(/${abs}/**)`,
    ...targets.map((t) => `Bash(*${t})`),
    ...BASH_READERS.flatMap((r) => targets.map((t) => `Bash(${r} *${t})`)),
  ];
}

function shellSpellings(p: string, home?: string): string[] {
  const out = [p];
  if (home) {
    const h = path.resolve(home);
    if (p.startsWith(h + path.sep)) {
      const rel = p.slice(h.length + 1);
      out.push(`~/${rel}`, `$HOME/${rel}`, "${HOME}/" + rel);
    }
  }
  for (const x of [...out])
    if (x.includes(" ")) out.push(x.replace(/ /g, "\\ "));
  return [...new Set(out)];
}

export const DENIED_TOOLS: readonly string[] = ["Artifact"];

export const SIGN_IN_DENY_RULES: readonly string[] = [
  "Bash(*web login*)",
  "Bash(*web claim-link*)",
  "Bash(*web token*)",
];

export function personConfigDenyRules(
  dir: string,
  distConfigFile?: string,
  home?: string,
): string[] {
  const abs = path.resolve(dir);
  const dist = distConfigFile ? path.resolve(distConfigFile) : null;
  return [
    `Edit(/${abs}/**)`,
    ...(dist
      ? [
          `Edit(/${dist})`,
          ...shellSpellings(dist, home).map((t) => `Bash(*${t}*)`),
        ]
      : []),
  ];
}

export function ownFilesDenyRules(
  files: readonly string[],
  home?: string,
): string[] {
  const abs = files.map((f) => path.resolve(f));
  return [
    ...abs.map((f) => `Edit(/${f})`),
    ...abs.flatMap((f) => shellSpellings(f, home).map((t) => `Bash(*${t}*)`)),
  ];
}

export const BASH_READERS = [
  "cat",
  "head",
  "tail",
  "less",
  "more",
  "xxd",
  "od",
  "strings",
  "base64",
  "cp",
] as const;

export function strayMcpServers(
  input: Pick<LaunchInput, "env" | "worktree" | "mcp">,
): { user: string[]; project: string[] } {
  const own = new Set(
    [
      input.mcp.name,
      input.mcp.hub?.name,
      ...(input.mcp.extra ?? []).map((x) => x.name),
    ].filter(Boolean),
  );
  const names = (o: unknown): string[] =>
    o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o) : [];
  const readJson = (f: string): Record<string, unknown> | null => {
    try {
      const v = JSON.parse(fs.readFileSync(f, "utf-8")) as unknown;
      return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const dirs = new Set<string>([path.resolve(input.worktree)]);
  try {
    dirs.add(fs.realpathSync(input.worktree));
  } catch {
    /* empty */
  }
  const user = new Set<string>();
  const home = input.env.HOME;
  const cfgFile = input.env.CLAUDE_CONFIG_DIR
    ? path.join(input.env.CLAUDE_CONFIG_DIR, ".claude.json")
    : home
      ? path.join(home, ".claude.json")
      : null;
  const cfg = cfgFile ? readJson(cfgFile) : null;
  if (cfg) {
    for (const n of names(cfg.mcpServers)) user.add(n);
    const projects = cfg.projects as Record<string, unknown> | undefined;
    for (const d of dirs)
      for (const n of names(
        (projects?.[d] as { mcpServers?: unknown } | undefined)?.mcpServers,
      ))
        user.add(n);
  }
  const project = new Set<string>();
  for (const d of dirs)
    for (let at = d; ; at = path.dirname(at)) {
      for (const n of names(readJson(path.join(at, ".mcp.json"))?.mcpServers))
        project.add(n);
      if (path.dirname(at) === at) break;
    }
  const keep = (x: Set<string>) => [...x].filter((n) => !own.has(n)).sort();
  return { user: keep(user), project: keep(project) };
}

export function settingsPath(input: Pick<LaunchInput, "filesDir">): string {
  return path.join(input.filesDir, "settings.json");
}

export function skillPacksPrompt(packs: LaunchInput["skillPacks"]): string {
  if (!packs?.length) return "";
  const lines = packs.map(
    (p) =>
      `The ${p.name} skills are loaded as the plugin ${p.name}. Before you use one, read ${p.dir}/docs/harness/claude-code.md once.`,
  );
  lines.push(
    "Den's rules win over a skill's: watch checks with github_watch, never merge or force-push, and hand a green PR to whoever merges.",
  );
  return `\n\n${lines.join("\n")}`;
}

function common(input: LaunchInput): {
  argv: string[];
  files: Record<string, string>;
  warnings: string[];
} {
  const file = mcpConfigPath(input);
  const mode = permissionMode(input);
  const inboxBase = input.mcp.hub?.inboxBase;
  const call = input.attention?.call;
  const inbox = inboxBase
    ? { base: inboxBase, ...(call ? { call } : {}) }
    : undefined;
  const gate = input.persona.guardrails?.hooks ? gateRouteArgs() : undefined;
  const baseHooks = input.persona.guardrails?.hooks
    ? guardrailHooks(
        GUARDRAILS_DIR,
        hookCommands(
          GUARDRAILS_DIR,
          process.execPath,
          {
            files: input.filesDir,
            after: input.rotateAfter ?? DEFAULT_ROTATE.afterCompactions,
          },
          idsInNames([product().title, input.workspace.name]),
          !isServerScope(input.workspace.name),
          input.apiOnly,
          inbox,
          gate,
        ),
        !!input.apiOnly,
      )
    : input.apiOnly || inbox
      ? apiOnlyHooks(
          input.apiOnly,
          GUARDRAILS_DIR,
          process.execPath,
          inbox && { ...inbox, files: input.filesDir },
        )
      : null;
  const envGuard = input.envHold?.guard;
  const guarded =
    envGuard === true && !baseHooks?.PreToolUse
      ? mergeHooks(baseHooks, envGuardHooks(GUARDRAILS_DIR, process.execPath))
      : baseHooks;
  if (envGuard === false && guarded) withoutEnvGuard(guarded);
  else if (guarded && input.envHold?.mask?.length)
    withEnvMask(guarded, input.envHold.mask);
  if (inbox && guarded)
    widenHookTimeouts(
      guarded,
      "Stop",
      hookCallBudgetSeconds(call ?? HOOK_CALL_DEFAULT),
    );
  const hooks = mergeHooks(
    input.persona.guardrails?.hooks
      ? mergeHooks(guarded, sandboxRefusalHooks())
      : guarded,
    input.attention
      ? attentionHooks(input.attention.base, input.attention.call, {
          file: path.join(input.filesDir, LOST_FILE),
          agent: input.agentId,
        })
      : null,
  );
  const allHooks = input.attention
    ? mergeHooks(
        hooks,
        subagentHooks(input.attention.base, input.attention.call),
      )
    : hooks;
  const den = input.denToolsAllowed ? denToolRules(input.mcp.name) : null;
  const hubAllow =
    input.mcp.hub?.allowTools === true
      ? [`mcp__${input.mcp.hub.name}`, `mcp__${input.mcp.hub.name}__*`]
      : [];
  const allow = [
    ...allowRules(input.allow ?? []),
    ...gateAllowRules(gate?.cli, input.allow ?? []),
    ...(den?.allow ?? []),
    ...serviceVerbRules(input.mcp.name),
    ...hubAllow,
  ];
  const ask = den?.ask ?? [];
  const noConnectors = input.claudeAiConnectors !== true;
  const strays = noConnectors ? null : strayMcpServers(input);
  const settings = settingsPath(input);
  return {
    argv: [
      "--mcp-config",
      file,
      ...(noConnectors ? ["--strict-mcp-config"] : []),
      "--settings",
      settings,
      ...(input.skillPacks ?? []).flatMap((p) => ["--plugin-dir", p.dir]),
      "--permission-mode",
      mode,
      ...(input.model ? ["--model", input.model] : []),
      "--append-system-prompt",
      rolePrompt(
        input.persona,
        input.agentId,
        input.workspace.name,
        input.mcp.name,
        input.webUrl ?? null,
      ) +
        skillPacksPrompt(input.skillPacks) +
        (input.mcp.hub ? `\n\n${HUB_PROMPT_LINE}` : "") +
        (input.mcp.hub?.loop ? `\n\n${input.mcp.hub.loop}` : ""),
    ],
    files: {
      [file]: mcpConfigJson(input.mcp),
      [settings]: `${JSON.stringify(
        {
          permissions: {
            ...(allow.length ? { allow } : {}),
            ...(ask.length ? { ask } : {}),
            deny: [
              ...new Set([
                ...DENIED_TOOLS,
                ...ownFilesDenyRules([settings, file], input.env?.HOME),
                ...(input.skillPacks ?? []).map(
                  (p) => `Edit(/${path.resolve(p.dir)}/**)`,
                ),
                ...(gate
                  ? ownFilesDenyRules([gate.settings], input.env?.HOME)
                  : []),
                ...(input.stateDir
                  ? bothSpellings(input.stateDir).flatMap((d) =>
                      stateDirDenyRules(d, input.env?.HOME, {
                        trailReadable: input.trailReadable === true,
                      }),
                    )
                  : []),
                ...credentialDirRules(
                  (input.edgeKeyDirs ?? []).flatMap(bothSpellings),
                  input.env?.HOME,
                ),
                ...(input.repoDirs?.length || input.playwrightAuthDir
                  ? repoSecretDenyRules(
                      (input.repoDirs ?? []).flatMap(bothSpellings),
                      input.playwrightAuthDir
                        ? bothSpellings(input.playwrightAuthDir)
                        : [],
                      input.env?.HOME,
                    )
                  : []),
                ...(input.otherStateDirs ?? []).flatMap((d) =>
                  otherStateDirRules(d, input.env?.HOME, [
                    ...(input.stateDir ? [input.stateDir] : []),
                    input.worktree,
                    ...(input.env?.HOME ? [input.env.HOME] : []),
                    ...(input.repoDirs ?? []),
                    ...(input.edgeKeyDirs ?? []),
                    ...(input.skillPacks ?? []).map((p) => p.dir),
                    input.filesDir,
                  ]),
                ),
                ...(input.testAnnounceDir
                  ? announceDirDenyRules(input.testAnnounceDir, input.env?.HOME)
                  : []),
                ...(input.installRegistryDir
                  ? bothSpellings(input.installRegistryDir).flatMap((d) =>
                      announceDirDenyRules(d, input.env?.HOME),
                    )
                  : []),
                ...(input.personConfigDir
                  ? personConfigDenyRules(
                      input.personConfigDir,
                      input.distConfigFile,
                      input.env?.HOME,
                    )
                  : []),
              ]),
            ],
          },
          ...(allHooks ? { hooks: allHooks } : {}),
          ...(noConnectors ? { disableClaudeAiConnectors: true } : {}),
          ...(strays
            ? {
                deniedMcpServers: strays.user.map((serverName) => ({
                  serverName,
                })),
                enableAllProjectMcpServers: false,
                disabledMcpjsonServers: strays.project,
              }
            : {}),
        },
        null,
        2,
      )}\n`,
    },
    warnings:
      mode === "bypassPermissions"
        ? [
            input.permission === "all"
              ? `⚠ agent ${input.agentId} starts with auto-approve all (bypassPermissions): Claude Code will not ask before running any tool`
              : `⚠ persona ${input.persona.id} sets permission_mode: bypassPermissions: Claude Code will not ask before running any tool`,
          ]
        : [],
  };
}

export function subagentEnv(input: LaunchInput): Record<string, string> {
  return input.subagentModel
    ? {
        CLAUDE_CODE_SUBAGENT_MODEL: input.subagentModel,
        CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1",
      }
    : {};
}

function binFor(input: LaunchInput): string {
  if (input.bin) return input.bin;
  const d = detect(input.env);
  if (!d.available || !d.path)
    throw new LaunchError(`${DEN_CLAUDE_ID}: ${d.why ?? `${BIN} not found`}`);
  return d.path;
}

export function firstPromptArg(text: string | undefined): string[] {
  const t = text?.trim();
  if (!t) return [];
  return [t.startsWith("-") ? `Prompt: ${t}` : t];
}

function nameArg(label: string | undefined): string[] {
  return label ? ["--name", label] : [];
}

const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function conversationsOf(
  rec: AgentRecord,
): { token: string; current: boolean }[] {
  const seen = new Set<string>();
  const out: { token: string; current: boolean }[] = [];
  for (const r of rec.rotations ?? [])
    if (
      r.conversation &&
      r.conversation !== rec.resumeToken &&
      !seen.has(r.conversation)
    ) {
      seen.add(r.conversation);
      out.push({ token: r.conversation, current: false });
    }
  if (rec.resumeToken) out.push({ token: rec.resumeToken, current: true });
  return out;
}

export function transcriptFile(
  token: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (!token || !TOKEN_RE.test(token)) return null;
  const root = claudeProjectsDir(env);
  let projects: string[] = [];
  try {
    projects = fs.readdirSync(root);
  } catch {
    return null;
  }
  for (const p of projects) {
    const file = path.join(root, p, `${token}.jsonl`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function envHold(input: LaunchInput): {
  env: Record<string, string>;
  files: Record<string, string>;
} {
  if (!input.envHold) return { env: {}, files: {} };
  const file = path.join(input.filesDir, ENV_HOLD_FILE);
  const h = input.envHold;
  return {
    env: { CLAUDE_ENV_FILE: file },
    files: { [file]: envHoldScript(h.hold, h.allow, h.own, {}) },
  };
}

const stampFiles = new Map<string, string>();

function stampedTranscript(
  token: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const k = `${claudeProjectsDir(env)}\0${token}`;
  const known = stampFiles.get(k);
  if (known && fs.existsSync(known)) return known;
  const file = transcriptFile(token, env);
  if (file) {
    stampFiles.delete(k);
    stampFiles.set(k, file);
    if (stampFiles.size > 4096)
      stampFiles.delete(stampFiles.keys().next().value as string);
  } else stampFiles.delete(k);
  return file;
}

export const denClaude: Runtime = {
  id: DEN_CLAUDE_ID,
  label: DEN_CLAUDE_CATALOG.name,
  vendor: DEN_CLAUDE_CATALOG.vendor,
  catalog: DEN_CLAUDE_CATALOG,
  denTools: true,
  firstPrompt: true,
  find: DEN_CLAUDE_FIND,
  models: () =>
    DEN_CLAUDE_MODELS.map((m) => ({ ...m, versions: [...m.versions] })),
  fullModel: DEN_CLAUDE_FULL_MODEL,
  permissions: DEN_CLAUDE_PERMISSIONS,
  detect,
  launch(input): LaunchOutput {
    const bin = binFor(input);
    const id = input.resumeToken ?? randomUUID();
    const c = common(input);
    const modeWarnings = modeCheck(input, bin);
    return {
      argv: [
        bin,
        "--session-id",
        id,
        ...nameArg(input.sessionLabel),
        ...c.argv,
        ...firstPromptArg(input.firstPrompt),
      ],
      env: { ...subagentEnv(input), ...envHold(input).env },
      files: { ...c.files, ...envHold(input).files },
      resumeToken: id,
      warnings: [...c.warnings, ...modeWarnings],
    };
  },
  resume(input) {
    if (!input.resumeToken) return null;
    const bin = binFor(input);
    const c = common(input);
    const modeWarnings = modeCheck(input, bin);
    return {
      argv: [
        bin,
        "--resume",
        input.resumeToken,
        ...nameArg(input.sessionLabel),
        ...c.argv,
      ],
      env: { ...subagentEnv(input), ...envHold(input).env },
      files: { ...c.files, ...envHold(input).files },
      warnings: [...c.warnings, ...modeWarnings],
    };
  },
  conversationExists(token, env = process.env) {
    return transcriptFile(token, env) !== null;
  },
  listSessions(scope, env = process.env) {
    try {
      return claudeConversations(scope, env);
    } catch {
      return [];
    }
  },
  listSessionsWhere(accept, env = process.env) {
    try {
      return claudeConversationsWhere(accept, env);
    } catch {
      return [];
    }
  },
  openPid(token, env = process.env, exclude = []) {
    return claudeOpenPid(token, env, exclude);
  },
  openPids(env = process.env, exclude = []) {
    return claudeOpenPids(env, exclude);
  },
  conversationCwd(token, env = process.env) {
    try {
      const file = transcriptFile(token, env);
      return file ? transcriptSummary(file).cwd : null;
    } catch {
      return null;
    }
  },
  jobPattern: /\/shell-snapshots\/snapshot-[^\s/]+\.sh/,
  turnBusy(token, env = process.env, opts = {}) {
    try {
      const file = transcriptFile(token, env);
      if (!file) return null;
      return transcriptBusy(
        file,
        Date.now(),
        undefined,
        opts.readMaxBytes,
        opts.since,
      );
    } catch {
      return null;
    }
  },
  lastPrompt(token, env = process.env, opts = {}) {
    try {
      return lastPrompt(
        transcriptFile(token, env),
        undefined,
        opts.readMaxBytes,
      );
    } catch {
      return null;
    }
  },
  sessionName(rec, env = process.env) {
    try {
      const file = transcriptFile(rec.resumeToken, env);
      return file ? unquoteTitle(transcriptTitle(file)) : null;
    } catch {
      return null;
    }
  },
  ...transcriptReads(transcriptFile, TURN_READ_MAX_BYTES),
  instructionFiles(cwd, env = process.env) {
    try {
      return instructionFiles(cwd, env);
    } catch {
      return [];
    }
  },
  helpers(rec, opts = {}) {
    const out: Helper[] = [];
    for (const c of conversationsOf(rec)) {
      const file = transcriptFile(c.token, opts.env);
      if (!file) continue;
      for (const h of readClaudeHelpers(file, {
        ...opts,
        agentLive: c.current ? opts.agentLive : false,
        liveSince: c.current ? opts.liveSince : undefined,
      }))
        out.push(c.current ? h : { ...h, earlier: true });
    }
    return sortHelpers(out);
  },
  helpersStamp(rec, env) {
    const out: number[] = [];
    for (const c of conversationsOf(rec)) {
      const file = stampedTranscript(c.token, env);
      if (!file) continue;
      const base = helpersDir(file);
      for (const sub of ["subagents", "workflows"])
        try {
          out.push(fs.statSync(path.join(base, sub)).mtimeMs);
        } catch {
          out.push(0);
        }
    }
    return out.join(",");
  },
  helperTranscript(rec, id, opts = {}) {
    for (const c of conversationsOf(rec)) {
      const file = transcriptFile(c.token, opts.env);
      if (!file) continue;
      const t = readClaudeHelperTranscript(file, id, {
        ...opts,
        agentLive: c.current ? opts.agentLive : false,
        liveSince: c.current ? opts.liveSince : undefined,
      });
      if (t)
        return c.current ? t : { ...t, helper: { ...t.helper, earlier: true } };
    }
    return null;
  },
  launchFailures: {
    noConversation: /no conversation found/i,
    idInUse: /already in use/i,
  },
  trustPrompt: {
    match:
      /(Do you trust the files in this folder\?|Is this a project you created or one you trust\?)[\s\S]*?(?:1\.\s*Yes|Yes, I trust this folder)/i,
    accept: "\r",
    cursor: "\u276f",
    yes: /^\s*(?:1\.\s*)?Yes\b/,
    down: "\x1b[B",
  },
  permissionPrompt: {
    match: /Do you want to [^?\n]{0,300}\?[\s\S]{0,400}?1\.\s*Yes/i,
    afterMax: 600,
  },
  inputPrompt: {
    match:
      /(?:^|\n)[ \t]*(?:│[ \t]*)?[>❯](?![\t\p{Zs}]*\d+[.)])(?:[\t\p{Zs}][^\n]*)?(?=\n[ \t]*[─━╰]|$)/u,
    afterMax: 400,
  },
  approvals: "terminal",
  envPassthrough: ["CLAUDE_CONFIG_DIR"],
  scrubEnv: ["CLAUDECODE", "CLAUDE_CODE_*"],
  subagentModel: true,
  launchEnv: ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE"],
  signInTokenEnv: DEN_CLAUDE_CATALOG.signIn?.env,
};

export function gateAllowRules(
  cli: string | undefined,
  commands: readonly string[],
): string[] {
  if (!cli) return [];
  return ["cpu", "browser"].flatMap((kind) =>
    allowRules(
      commands.map((c) => `${shellQuote(cli)} gate run --kind ${kind} -- ${c}`),
    ),
  );
}

export function gateRouteArgs(): GateRouteArgs | undefined {
  try {
    const cli = distributionBin(product().cli, getDistRoot(), getEngineRoot());
    return cli
      ? { cli, settings: path.join(gateDir(), "settings.json") }
      : undefined;
  } catch {
    return undefined;
  }
}
