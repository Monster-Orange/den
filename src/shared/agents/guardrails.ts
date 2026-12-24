import { ATTENTION_EVENTS } from "./guardrails/attention-hook.js";
import { stableNode } from "../stable-node.js";
import {
  HOOK_CALL_DEFAULT,
  hookCallBudgetSeconds,
  hookCallFlags,
  type HookCall,
} from "./guardrails/hook-call.js";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { enginePath, scriptEntrypoint, type EngineCommand } from "../engine.js";

export interface Guardrails {
  hooks: boolean;
  instructions: boolean;
}

export const DEFAULT_PACK_GUARDRAILS: Guardrails = {
  hooks: true,
  instructions: true,
};

export const PACK_GUARDRAILS: Guardrails = {
  hooks: false,
  instructions: false,
};

export const GUARDRAILS_DIR = enginePath(
  "src",
  "shared",
  "agents",
  "guardrails",
);

export const NO_HANDBACK_SECTION = `### Talking with the person

You talk with the person as you go; there is no work to hand back, so don't
write a hand-back. End each turn with a plain sentence or one question.
Every message you end a turn with is read by a person: explain each ID in it.`;

export function sharedInstructions(
  dir: string = GUARDRAILS_DIR,
  opts: { handback?: boolean } = {},
): string {
  const text = fs
    .readFileSync(path.join(dir, "instructions.md"), "utf-8")
    .trim();
  if (opts.handback !== false) return text;
  const at = text.indexOf("### Handing work back");
  if (at < 0) return text;
  const next = text.indexOf("\n### ", at + 1);
  return (
    text.slice(0, at) +
    NO_HANDBACK_SECTION +
    (next < 0 ? "" : `\n${text.slice(next)}`)
  ).trim();
}

export function shellQuote(s: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(s)
    ? s
    : `'${s.replace(/'/g, `'\\''`)}'`;
}

const commandLine = (c: EngineCommand): string =>
  [c.command, ...c.args].map(shellQuote).join(" ");

export interface HookCommands {
  pretooluse: string;
  stop: string;
  rotation: string;
}

export interface RotationArgs {
  files: string;
  after: number;
}

export interface ApiOnlyArgs {
  rules: string;
  audit: string;
}

export interface InboxHookArgs {
  base: string;
  call?: HookCall;
}

export interface GateRouteArgs {
  cli: string;
  settings: string;
  launch?: string;
}

const inboxFlags = (inbox: InboxHookArgs): string[] => [
  "--hub-inbox",
  inbox.base,
  ...(inbox.call ? hookCallFlags(inbox.call) : []),
];

export const PRETOOL_MATCHER = "Bash|Read";
export const PRETOOL_MATCHER_API_ONLY =
  "Bash|Read|Write|Edit|MultiEdit|NotebookEdit|Grep|Glob";

export function hookCommands(
  dir: string = GUARDRAILS_DIR,
  node: string = stableNode(),
  rotation?: RotationArgs,
  known: readonly string[] = [],
  handback: boolean = true,
  apiOnly?: ApiOnlyArgs,
  inbox?: InboxHookArgs,
  gate?: GateRouteArgs,
): HookCommands {
  const more = (c: EngineCommand): EngineCommand =>
    rotation
      ? {
          command: c.command,
          args: [
            ...c.args,
            "--files",
            rotation.files,
            "--after",
            String(rotation.after),
          ],
        }
      : c;
  return {
    pretooluse: commandLine({
      command: node,
      args: [
        path.join(dir, "pretooluse.mjs"),
        ...(apiOnly
          ? ["--api-only", apiOnly.rules, "--audit", apiOnly.audit]
          : []),
        ...(gate ? ["--gate", gate.cli, "--gate-settings", gate.settings] : []),
        ...(gate?.launch ? ["--launch-settings", gate.launch] : []),
      ],
    }),
    stop: commandLine(
      ((c: EngineCommand): EngineCommand => ({
        command: c.command,
        args: [
          ...c.args,
          ...known.flatMap((k) => ["--known", k]),
          ...(handback ? [] : ["--no-handback"]),
          ...(inbox ? inboxFlags(inbox) : []),
        ],
      }))(more(scriptEntrypoint("src/shared/agents/guardrails/stop-hook.ts"))),
    ),
    rotation: commandLine(
      more(scriptEntrypoint("src/shared/agents/guardrails/rotation-hook.ts")),
    ),
  };
}

export function guardrailHooks(
  dir: string = GUARDRAILS_DIR,
  cmds: HookCommands = hookCommands(dir),
  apiOnly: boolean = false,
): Record<string, unknown> {
  const fragment = JSON.parse(
    fs.readFileSync(path.join(dir, "hooks.json"), "utf-8"),
  ) as { hooks: Record<string, unknown> };
  const fill = (v: unknown): unknown => {
    if (typeof v === "string")
      return v.replace(
        /\{(pretooluse|stop|rotation)\}/g,
        (_, k: keyof HookCommands) => cmds[k],
      );
    if (Array.isArray(v)) return v.map(fill);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, fill(x)]),
      );
    return v;
  };
  const hooks = fill(fragment.hooks) as Record<string, unknown>;
  if (apiOnly)
    for (const h of (hooks.PreToolUse as { matcher?: string }[]) ?? [])
      if (h.matcher === PRETOOL_MATCHER) h.matcher = PRETOOL_MATCHER_API_ONLY;
  return hooks;
}

export function attentionHooks(
  base: string,
  call: HookCall = HOOK_CALL_DEFAULT,
  lost?: { file: string; agent: string },
): Record<string, unknown[]> {
  const cmd = commandLine(
    ((c: EngineCommand): EngineCommand => ({
      command: c.command,
      args: [
        ...c.args,
        "--den",
        base,
        ...hookCallFlags(call),
        ...(lost ? ["--lost", lost.file, "--agent", lost.agent] : []),
      ],
    }))(scriptEntrypoint("src/shared/agents/guardrails/attention-hook.ts")),
  );
  const entry = {
    hooks: [
      {
        type: "command",
        command: cmd,
        timeout: Math.max(10, hookCallBudgetSeconds(call)),
      },
    ],
  };
  return Object.fromEntries(ATTENTION_EVENTS.map((e) => [e, [entry]]));
}

export function subagentHooks(
  base: string,
  call: HookCall = HOOK_CALL_DEFAULT,
): Record<string, unknown[]> {
  const c = scriptEntrypoint("src/shared/agents/guardrails/subagent-hook.ts");
  return {
    PreToolUse: [
      {
        matcher: "Agent|Task",
        hooks: [
          {
            type: "command",
            command: commandLine({
              command: c.command,
              args: [...c.args, "--den", base, ...hookCallFlags(call)],
            }),
            timeout: Math.max(10, hookCallBudgetSeconds(call)),
          },
        ],
      },
    ],
  };
}

export function sandboxRefusalHooks(): Record<string, unknown[]> {
  const entry = {
    hooks: [
      {
        type: "command",
        command: commandLine(
          scriptEntrypoint("src/shared/agents/guardrails/sandbox-refusal.ts"),
        ),
        timeout: 10,
      },
    ],
  };
  return { PostToolUse: [entry], PostToolUseFailure: [entry] };
}

export function widenHookTimeouts(
  hooks: Record<string, unknown> | null,
  event: string,
  seconds: number,
): void {
  const entries = hooks?.[event];
  if (!Array.isArray(entries)) return;
  for (const e of entries as { hooks?: { timeout?: number }[] }[])
    for (const h of e.hooks ?? [])
      if (typeof h.timeout === "number" && h.timeout < seconds)
        h.timeout = seconds;
}

export function mergeHooks(
  a: Record<string, unknown> | null,
  b: Record<string, unknown[]> | null,
): Record<string, unknown> | null {
  if (!a) return b;
  if (!b) return a;
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b))
    out[k] = [...((out[k] as unknown[] | undefined) ?? []), ...v];
  return out;
}

export function withReadHooks(
  hooks: Record<string, unknown> | null,
  repos: readonly string[] = [],
  grants: readonly string[] = [],
): Record<string, unknown> | null {
  if (!repos.length && !grants.length) return hooks;
  return mergeHooks(
    hooks,
    worktreeReadHooks(repos, undefined, undefined, grants),
  );
}

function placeOf(repo: string): [string, string] | null {
  try {
    let top = fs.realpathSync.native(repo);
    while (!fs.lstatSync(path.join(top, ".git"), { throwIfNoEntry: false })) {
      if (path.dirname(top) === top) return null;
      top = path.dirname(top);
    }
    const common = execFileSync(
      "git",
      ["-C", repo, "rev-parse", "--git-common-dir"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 5000,
        env: Object.fromEntries(
          Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_DIR")),
        ),
      },
    ).trim();
    return [top, fs.realpathSync.native(path.resolve(repo, common))];
  } catch {
    return null;
  }
}

const pinsOf = (repos: readonly string[]): string =>
  JSON.stringify(Object.fromEntries(repos.map((r) => [r, placeOf(r)])));

export function worktreeReadHooks(
  repos: readonly string[],
  dir: string = GUARDRAILS_DIR,
  node: string = stableNode(),
  allowed: readonly string[] = [],
): Record<string, unknown[]> {
  return {
    PreToolUse: [
      {
        matcher: "Read|Grep|Glob",
        hooks: [
          {
            type: "command",
            command: commandLine({
              command: node,
              args: [
                path.join(dir, "worktree-read.mjs"),
                ...repos.flatMap((r) => ["--repo", r]),
                ...(repos.length ? ["--pin", pinsOf(repos)] : []),
                ...allowed.flatMap((a) => ["--allow", a]),
              ],
            }),
            timeout: 10,
          },
        ],
      },
    ],
  };
}

export function envGuardHooks(
  dir: string = GUARDRAILS_DIR,
  node: string = stableNode(),
): Record<string, unknown[]> {
  return {
    PreToolUse: [
      {
        matcher: "Bash",
        hooks: [
          {
            type: "command",
            command: commandLine({
              command: node,
              args: [path.join(dir, "pretooluse.mjs"), "--no-guardrails"],
            }),
            timeout: 10,
          },
        ],
      },
    ],
  };
}

export const NO_ENV_GUARD_FLAG = "--no-env-guard";

export function withEnvMask(
  hooks: Record<string, unknown>,
  args: readonly string[],
): void {
  const q = (a: string) => `'${a.replace(/'/g, `'\\''`)}'`;
  const tail = args.map(q).join(" ");
  const pre = hooks.PreToolUse as
    | { hooks?: { command?: string }[] }[]
    | undefined;
  for (const m of pre ?? [])
    for (const h of m.hooks ?? [])
      if (typeof h.command === "string" && h.command.includes("pretooluse.mjs"))
        h.command = `${h.command} ${tail}`;
}

export function withoutEnvGuard(hooks: Record<string, unknown>): void {
  const pre = hooks.PreToolUse as
    | { hooks?: { command?: string }[] }[]
    | undefined;
  for (const m of pre ?? [])
    for (const h of m.hooks ?? [])
      if (typeof h.command === "string" && h.command.includes("pretooluse.mjs"))
        h.command = `${h.command} ${NO_ENV_GUARD_FLAG}`;
}

export function apiOnlyHooks(
  apiOnly: ApiOnlyArgs | undefined,
  dir: string = GUARDRAILS_DIR,
  node: string = stableNode(),
  inbox?: InboxHookArgs & { files: string },
): Record<string, unknown> {
  const stop = inbox
    ? {
        Stop: [
          {
            hooks: [
              {
                type: "command",
                command: commandLine(
                  ((c: EngineCommand): EngineCommand => ({
                    command: c.command,
                    args: [
                      ...c.args,
                      "--inbox-only",
                      "--files",
                      inbox.files,
                      ...inboxFlags(inbox),
                    ],
                  }))(
                    scriptEntrypoint(
                      "src/shared/agents/guardrails/stop-hook.ts",
                    ),
                  ),
                ),
                timeout: Math.max(
                  30,
                  hookCallBudgetSeconds(inbox.call ?? HOOK_CALL_DEFAULT),
                ),
              },
            ],
          },
        ],
      }
    : {};
  if (!apiOnly) return stop;
  return {
    ...stop,
    PreToolUse: [
      {
        matcher: PRETOOL_MATCHER_API_ONLY,
        hooks: [
          {
            type: "command",
            command: commandLine({
              command: node,
              args: [
                path.join(dir, "pretooluse.mjs"),
                "--api-only",
                apiOnly.rules,
                "--audit",
                apiOnly.audit,
                "--no-guardrails",
              ],
            }),
            timeout: 10,
          },
        ],
      },
    ],
  };
}
