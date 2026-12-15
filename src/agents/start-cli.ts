import {
  type AgentsResolved,
  AgentError,
  RUNTIME_QUARANTINED,
  usage,
  refused,
  EXIT_POLL_MS,
  EXIT_TAIL_LINES,
  agentMcp,
  agentsMayReadTrail,
  agentHub,
} from "./deps-cli.js";
import { withAgentSecrets } from "../secrets/agent-github.js";
import {
  type Runtime,
  getRuntime,
  runtimeIds,
  agentSessionEnv,
  type LaunchInput,
  LaunchError,
  DEFAULT_RUNTIME_ID,
  type LaunchOutput,
} from "../shared/agents/runtimes.js";
import type { RuntimeDetect } from "../shared/agents/runtime.js";
import { binSettingKey } from "../shared/agents/runtime-search.js";
import * as path from "path";
import {
  syncCatalog,
  interactiveSearch,
  detectRuntime,
  effectiveRotation,
  registries,
  personas,
  availableOrRefuse,
} from "./personas-cli.js";
import { hubSkillsFor } from "./hub-skill-delivery.js";
import { hubSkillsKey } from "../shared/agents/hub-skills-store.js";
import { readHubBinding } from "../hub-link/hub-binding.js";
import { personaFor, recordedPersonaFields } from "./persona-pin.js";
import type { SessionInfo } from "../sessions/types.js";
import {
  type AgentRecord,
  nameSlug,
  listRecords,
  readRecord,
  AGENT_ID_RE,
  writeRecord,
  agentFilesDir,
  writeRuntimeFiles,
  type Override,
  checkDisplayName,
} from "../shared/agents/records.js";
import { withClient } from "../sessions/sessions-command.js";
import {
  AGENTS_RESERVED_KEYS,
  type ResolvedAgentsConfig,
  readUserConfig,
} from "../shared/den-config.js";
import { HostError, type HostClient } from "../sessions/client.js";
import {
  mintActorToken,
  writeActorTokenFile,
  revokeActorToken,
  removeActorTokenFile,
  bindActorSession,
  ACTOR_TOKEN_FILE_ENV,
} from "../sign-in/actor-token.js";
import {
  type SandboxWrap,
  removeSessionTmp,
  sandboxSetting,
  sandboxRequired,
} from "../shared/agents/sandbox.js";
import {
  type AgentSigning,
  signingKeyAddLine,
} from "../shared/agents/git-signing.js";
import {
  isFromBefore,
  sandboxSetByPerson,
  LEGACY_SANDBOX_REASON,
} from "../shared/agents/sandbox-rollout.js";
import { projectAgentCap } from "../shared/agents/project-cap.js";
import { engineVersion } from "../shared/paths.js";
import {
  envHoldMark,
  holdOnAtStart,
} from "../shared/agents/env-hold-rollout.js";
import { redactSecrets } from "../secrets/redact.js";
import type { Persona } from "../shared/agents/personas.js";
import { effectiveSubagentModel } from "../shared/agents/subagents.js";
import {
  type PermissionIntent,
  checkIntent,
  intentOf,
  checkCommands,
} from "../shared/agents/permissions.js";
import * as fs from "fs";
import { edgeKeyDirs, narrowEdgeDirs } from "../edge/key-dirs.js";
import {
  registryDir,
  registerInstall,
  listOtherInstalls,
} from "../shared/install-registry.js";
import { listAnnounced, announceDir } from "../test-installs/index.js";
import { PLAYWRIGHT_AUTH_DIR } from "../secrets/credential-paths.js";
import { product, installLocationEnv } from "../shared/product.js";
import {
  envMaskArgs,
  defaultEnvHold,
  type EnvHoldSettings,
  checkProjectEnvAllow,
  allowedFor as envAllowedFor,
  ENV_HOLD_FILE,
  envHoldScript,
} from "../shared/agents/env-hold.js";
import { writeApiOnlyRules } from "../shared/agents/api-only.js";
import {
  isServerScope,
  SERVER_AGENT_ID,
} from "../shared/agents/server-agent.js";
import { safeWebUrl, checkWorkspaceName, agentsConfig } from "./rows-cli.js";
import { hookCallSettings } from "../shared/agents/guardrails/hook-call.js";
import {
  agentSkillPacks,
  personOwnPlugins,
  SKILL_PACK_RUNTIMES,
  readSkillPacksConfig,
} from "../projects/skill-packs/launch.js";
import * as os from "os";
import { AGENT_ACTOR_ENV } from "../sessions/env.js";
import {
  workspaceEntryRaw,
  workspacePermissionKey,
} from "../projects/environment-manager/workspaces.js";
import { checkModelChoice } from "../shared/agents/persona-store.js";
import { rolePreset } from "../shared/agents/roles.js";
import { DEN_PTY_ID } from "../sessions/den-pty.js";
import {
  instructionCheck,
  contextTokensFor,
  writeInstructionCheck,
  instructionWarning,
} from "../shared/agents/context-watch.js";
import { resolveMode } from "../shared/agents/effective-mode.js";
import { inScope } from "../shared/agents/conversations.js";
import { ownFolder } from "../projects/environment-manager/local-checkout.js";
import { lockAgent } from "./lifecycle-cli.js";
import { defaultAgentFolder, linkFields } from "./import-create-cli.js";
import { peerSessionName } from "../shared/agents/session-name.js";
import {
  handoffFile,
  archiveHandoff,
  launchRotation,
} from "../shared/agents/rotation.js";
import { sessionName } from "../sessions/names.js";
import { auditVia } from "../test-installs/test-person.js";
import { noteHubMcpInit } from "../shared/agents/hub-mcp-connect.js";

export function quarantineOrRefuse(
  d: AgentsResolved,
  rt: Runtime,
  det: RuntimeDetect,
): void {
  if (!det.available || !det.quarantined || !det.path) return;
  const name = rt.label || rt.id;
  const key = binSettingKey(rt.id);
  const others = (det.others ?? []).filter((o) => !o.quarantined);
  const dir = path.dirname(det.path);
  throw new AgentError(
    `${rt.id} can't start: macOS has quarantined ${det.path} (com.apple.quarantine), so Den did not run it and macOS showed no warning. ` +
      (others.length
        ? `A person can use another copy found (${others.map((o) => o.path).join(", ")}) or clear this one.`
        : "A person can clear it, or install another copy."),
    {
      status: 409,
      code: RUNTIME_QUARANTINED,
      hints: [
        ...others.map(
          (o) =>
            `Use another copy: set ${key} to ${o.path} in ${d.userConfigFile()} (or Settings › Runtimes › Use this).`,
        ),
        `Or clear it yourself: in ${dir}, run ${path.basename(det.path)} once from a terminal and allow it when macOS asks. Den never removes the quarantine.`,
      ],
      quarantined: {
        runtime: rt.id,
        name,
        path: det.path,
        dir,
        scope: det.source === "workspace" ? "workspace" : "global",
        setting: key,
        others,
      },
    },
  );
}

export async function notQuarantined(
  d: AgentsResolved,
  runtime: string,
  ws?: string,
): Promise<void> {
  syncCatalog(d);
  const rt = getRuntime(runtime);
  if (!rt) return;
  await interactiveSearch(d, [rt], ws);
  quarantineOrRefuse(d, rt, detectRuntime(d, rt, ws));
}

export function runtimeFor(id: string): Runtime {
  const rt = getRuntime(id);
  if (!rt)
    throw usage(`no runtime "${id}" (runtimes: ${runtimeIds().join(", ")})`);
  return rt;
}

export function sessionOf(
  sessions: SessionInfo[],
  rec: AgentRecord,
): SessionInfo | undefined {
  return sessions.find((s) => s.ref.id === rec.session.id);
}

export function liveSessionOf(
  sessions: SessionInfo[],
  rec: AgentRecord,
): SessionInfo | undefined {
  const own = sessionOf(sessions, rec);
  if (own && !own.exited) return own;
  return sessions.find((s) => !s.exited && s.name === rec.sessionName) ?? own;
}

export function launchedFromHandoff(rec: AgentRecord): boolean {
  const token = rec.resumeToken;
  if (!token || !rec.launched || !rec.rotations?.length) return false;
  return rec.rotations.every((x) => x.conversation !== token);
}

async function namedId(
  d: AgentsResolved,
  name: string,
  ws: string,
): Promise<string | null> {
  const slug = nameSlug(name);
  const sessions = await withClient(d, (c) => c.list());
  const live = (rec: AgentRecord) => {
    const s = sessionOf(sessions, rec);
    return s && !s.exited ? s : undefined;
  };
  for (const rec of listRecords(d.stateDir())) {
    if (rec.workspace !== ws) continue;
    const same =
      rec.id === slug ||
      (rec.displayName ?? "").toLowerCase() === name.toLowerCase();
    const s = same ? live(rec) : undefined;
    if (s)
      throw new AgentError(`agent ${rec.id} is running (${s.name})`, {
        status: 409,
        hints: [`Attach: ${d.cli} sessions attach ${s.name}`],
        running: { id: rec.id, sessionId: s.ref.id },
      });
  }
  return namedIdChoice(d.stateDir(), name);
}

export function namedIdChoice(stateDir: string, name: string): string | null {
  const slug = nameSlug(name);
  if (!slug) return null;
  if (!readRecord(stateDir, slug)) return slug;
  const stem = slug.slice(0, 58);
  for (let n = 2; n < 1000; n++) {
    const id = `${stem}-${n}`;
    if (!readRecord(stateDir, id)) return id;
  }
  throw refused(`no free agent id for ${slug}: give one with --id`);
}

export function defaultId(
  stateDir: string,
  persona: string,
  ws: string,
): string {
  const rec = readRecord(stateDir, persona);
  if (!rec) return persona;
  const base = rec.workspace === ws ? persona : `${persona}-${ws}`.slice(0, 64);
  if (base !== persona && !readRecord(stateDir, base)) return base;
  const stem = base.slice(0, 58);
  for (let n = 2; n < 1000; n++) {
    const id = `${stem}-${n}`;
    if (!readRecord(stateDir, id)) return id;
  }
  throw refused(`no free agent id for ${persona}: give one with --id`);
}

function checkId(where: string, id: string): void {
  if (!AGENT_ID_RE.test(id) || AGENTS_RESERVED_KEYS.includes(id))
    throw usage(
      `${where}: --id "${id}" must be letters, digits, ".", "_" or "-" (1-64), ` +
        `and not ${AGENTS_RESERVED_KEYS.join(" or ")}`,
    );
}

interface Launch {
  rec: Omit<AgentRecord, "session" | "startedAt">;
  existing?: boolean;
  argv: string[];
  env: Record<string, string>;
  passthrough?: readonly string[];
  launchEnv?: readonly string[];
  tokenEnv?: string;
  grants: readonly string[];
  binDir?: string;
}

export function binDirOf(det: RuntimeDetect): { binDir?: string } {
  return (det.source === "setting" ||
    det.source === "workspace" ||
    det.source === "interactive-shell") &&
    det.path
    ? { binDir: path.dirname(det.path) }
    : {};
}

function capOrThrow(
  d: AgentsResolved,
  e: unknown,
  project?: { key: string },
): never {
  const mine =
    e instanceof HostError && /\(agents\.max_per_project\)$/.test(e.message);
  if (e instanceof HostError && e.code === "cap")
    throw new AgentError(
      mine && project
        ? e.message.replace(/\(agents\.max_per_project\)$/, `(${project.key})`)
        : e.message,
      {
        status: 429,
        code: "cap",
        hints: [
          mine && project
            ? `Stop one of its agents first (\`${d.cli} agents stop <id>\`), or raise ${project.key}.`
            : `Stop one first (\`${d.cli} agents stop <id>\`), or raise agents.max_concurrent.`,
        ],
      },
    );
  throw e;
}

export async function startSession(
  d: AgentsResolved,
  c: HostClient,
  launch: Launch,
  old: SessionInfo | undefined,
  extra: Partial<AgentRecord>,
): Promise<{
  rec: AgentRecord;
  info: SessionInfo;
  signInWarning?: string;
  sandboxWarning?: string;
  signingWarning?: string;
}> {
  if (old?.exited) await c.forget(old.ref.id);
  const cfgNow = d.agentsConfig();
  const id = launch.rec.id;
  const hold = agentEnvHold(d, cfgNow.envHold, id, launch.rec.workspace);
  const signIn = await d.agentSignIn(
    launch.tokenEnv,
    launch.rec.runtime,
    launch.rec.cwd,
  );
  const gh = await withAgentSecrets(signIn, hold.own, d, id);
  const tty = d.stdout.isTTY;
  const minted = mintActorToken(d.stateDir(), {
    agentId: id,
    workspace: launch.rec.workspace,
    grants: launch.grants,
    sessionName: launch.rec.sessionName,
  });
  let info: SessionInfo;
  let box: SandboxWrap;
  let legacy = false;
  let sessionTmp: string | undefined;
  let signing: AgentSigning | undefined;
  let signingWarning: string | undefined;
  try {
    const tokenFile = writeActorTokenFile(d.stateDir(), id, minted.token);
    try {
      signing = d.agentSigning(launch.rec.cwd, id);
      hold.own.push(...Object.keys(d.agentCommitEnv(signing, gh.pairs, id)));
      if (signing?.made)
        signingWarning = `${id} signs its commits with the agents' new SSH key. GitHub shows them Verified once you add it: ${signingKeyAddLine(signing)}`;
    } catch (e) {
      signingWarning = `${id}'s commits can't be signed with the agents' key: ${e instanceof Error ? e.message : String(e)}`;
    }
    rewriteEnvHold(d, id, hold, d.agentCommitEnv(signing, gh.pairs, id));
    legacy =
      launch.existing === true &&
      isFromBefore(launch.rec as AgentRecord) &&
      !sandboxSetByPerson(d.agentsConfig(), id);
    box = legacy
      ? {
          applied: false,
          argv: launch.argv,
          env: {},
          reason: LEGACY_SANDBOX_REASON,
        }
      : (() => {
          removeSessionTmp(launch.rec.sessionTmp, d.sessionTmpBase);
          if (sandboxSetting(d.agentsConfig(), id)) {
            try {
              sessionTmp = d.sessionTmp();
            } catch {
              sessionTmp = undefined;
            }
          }
          const w = d.agentSandbox(launch.argv, id, sessionTmp);
          if (!w.applied) {
            removeSessionTmp(sessionTmp, d.sessionTmpBase);
            sessionTmp = undefined;
          }
          return w;
        })();
    if (!box.applied && sandboxRequired(d.agentsConfig(), id))
      throw refused(
        `agents start: ${id} needs the agent sandbox (agents.sandbox: required), and it can't apply here: ${box.reason ?? "no sandbox"}`,
        [`\`${d.cli} agents doctor\` shows why.`],
        409,
      );
    let projectCap: { limit: number; key: string };
    try {
      projectCap = projectAgentCap(
        launch.rec.workspace,
        d.agentsConfig().maxPerProject ?? 0,
      );
    } catch (e) {
      throw usage(`agents start: ${(e as Error).message}`);
    }
    info = await c
      .start(
        {
          name: launch.rec.sessionName,
          cwd: launch.rec.cwd,
          argv: box.argv,
          env: agentSessionEnv(
            d.env,
            { envPassthrough: launch.passthrough, launchEnv: launch.launchEnv },
            launch.env,
            id,
            tokenFile,
            launch.binDir ? [launch.binDir] : [],
            {
              ...d.agentCommitEnv(signing, gh.pairs, id),
              ...box.env,
            },
            signIn.env,
            hold,
          ),
          cols: (tty && d.stdout.columns) || 80,
          rows: (tty && d.stdout.rows) || 24,
        },
        {
          limit: d.maxConcurrent(),
          pool: "agents",
          project: launch.rec.workspace,
          projectLimit: projectCap.limit,
        },
      )
      .catch((e: unknown) => capOrThrow(d, e, projectCap));
  } catch (e) {
    revokeActorToken(d.stateDir(), minted.key);
    removeActorTokenFile(d.stateDir(), id);
    removeSessionTmp(sessionTmp, d.sessionTmpBase);
    throw e;
  }
  bindActorSession(d.stateDir(), minted.key, info.ref.id);
  const rec: AgentRecord = {
    ...launch.rec,
    session: { backend: info.ref.backend, id: info.ref.id },
    startedAt: info.startedAt,
    grants: [...launch.grants],
    ...extra,
  };
  const denV = engineVersion();
  if (denV) rec.denVersion = denV;
  else delete rec.denVersion;
  if (sessionTmp) rec.sessionTmp = sessionTmp;
  else delete rec.sessionTmp;
  delete rec.stoppedAt;
  delete rec.endedAt;
  delete rec.exitCode;
  delete rec.interruptedAt;
  delete rec.restartFailed;
  delete rec.trustAsked;
  delete rec.trustDeclined;
  delete rec.startedIn;
  rec.envHold = envHoldMark(hold.on);
  if (signIn.account) rec.signIn = { ...signIn.account };
  else delete rec.signIn;
  rec.sandbox = box.applied
    ? { applied: true, ...(box.tool ? { tool: box.tool } : {}) }
    : {
        applied: false,
        ...(legacy ? { legacy: true as const } : {}),
        ...(box.reason ? { reason: box.reason } : {}),
      };
  writeRecord(d.stateDir(), rec);
  return {
    rec,
    info,
    ...(signIn.warning ? { signInWarning: signIn.warning } : {}),
    ...(box.applied
      ? {}
      : {
          sandboxWarning: `${rec.id} runs outside the agent sandbox (Den's state is writable to it): ${box.reason ?? "no sandbox here"}`,
        }),
    ...(signingWarning ? { signingWarning } : {}),
  };
}

/* eslint-disable no-control-regex */
const TERMINAL_ESCAPE =
  /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()*+\-./][ -~]|\x1b[0-9:;<=>?@-Z\\-_]/g;
/* eslint-enable no-control-regex */

export function plainLines(text: string): string[] {
  return (
    text
      .replace(TERMINAL_ESCAPE, "")
      .split(/\r?\n/)
      .map((l) => l.slice(l.lastIndexOf("\r") + 1))
      // eslint-disable-next-line no-control-regex
      .map((l) => l.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trimEnd())
      .filter((l) => l.trim())
  );
}

export interface EarlyExit {
  exitCode?: number;
  tail: string[];
  said: string;
  sessionName: string;
}

export async function exitedAtOnce(
  d: AgentsResolved,
  c: HostClient,
  info: SessionInfo,
): Promise<EarlyExit | null> {
  const deadline = Date.now() + d.exitWatchMs;
  while (Date.now() < deadline) {
    await new Promise((r) =>
      setTimeout(r, Math.min(EXIT_POLL_MS, Math.max(0, deadline - Date.now()))),
    );
    const s = (await c.list()).find((x) => x.ref.id === info.ref.id);
    if (!s) return null;
    if (!s.exited) continue;
    if (s.exitCode === 0) return null;
    const lines = plainLines(
      (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8"),
    );
    const tail = lines.slice(-EXIT_TAIL_LINES).map((l) => redactSecrets(l));
    return {
      ...(s.exitCode === undefined ? {} : { exitCode: s.exitCode }),
      tail,
      said: lines.join("\n"),
      sessionName: s.name,
    };
  }
  return null;
}

export function subagentsField(
  rt: Runtime,
  persona: Persona,
  cfg: ResolvedAgentsConfig,
): Pick<AgentRecord, "subagents"> {
  if (!rt.subagentModel) return {};
  const e = effectiveSubagentModel(persona, cfg.subagents);
  return {
    subagents: { ...(e.model ? { model: e.model } : {}), from: e.from },
  };
}

export function launchInput(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  ws: string,
  id: string,
  model: string | undefined,
  bin?: string,
  only?: readonly string[],
  perms: { permission?: PermissionIntent; allow?: string[] } = {},
  runtimeId?: string,
): LaunchInput {
  const grants = only ? [...only] : (cfg.agents[id]?.grants ?? []);
  for (const g of grants)
    if (!d.workspaceExists(g))
      throw refused(
        `agents.${id}.grants: project "${g}" does not exist`,
        [],
        422,
      );
  const dir = d.workspaceDir(ws);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw refused(`project ${ws}'s directory ${dir} does not exist`);
  const after = effectiveRotation(
    d,
    cfg,
    { id, persona: persona.id, workspace: ws, cwd: dir },
    persona,
  ).afterCompactions;
  const ownEdgeKeys = edgeKeyDirs(d.distRoot());
  const ownEdgeDeny = narrowEdgeDirs(ownEdgeKeys, [
    path.resolve(d.stateDir()),
    path.resolve(d.distRoot()),
    path.resolve(dir),
  ]);
  const reg = registryDir({ ...process.env, ...d.env });
  const others = (() => {
    try {
      registerInstall(reg, {
        stateDir: d.stateDir(),
        edgeKeyDirs: ownEdgeKeys,
      });
    } catch {
      /* empty */
    }
    return listOtherInstalls(reg, {
      ownStateDir: d.stateDir(),
      home: { ...process.env, ...d.env }.HOME,
      protect: [d.distRoot(), dir],
    });
  })();
  return {
    persona,
    workspace: { name: ws, dir },
    agentId: id,
    worktree: dir,
    ...(model ? { model } : {}),
    mcp: agentMcp(d, ws, id, grants),
    filesDir: agentFilesDir(d.stateDir(), id),
    stateDir: d.stateDir(),
    ...(agentsMayReadTrail(cfg, d.stateDir()) ? { trailReadable: true } : {}),
    otherStateDirs: [
      ...new Set([
        ...listAnnounced(announceDir(), { ownStateDir: d.stateDir() }).map(
          (a) => a.stateDir,
        ),
        ...others.map((o) => o.stateDir),
      ]),
    ],
    repoDirs: [
      ...new Set(
        [ws, ...grants].flatMap((w) => {
          try {
            return d
              .workspaceServices(w)
              .map((s) => s.path)
              .filter((p) => !!p && path.isAbsolute(p));
          } catch {
            return [];
          }
        }),
      ),
    ],
    playwrightAuthDir: path.join(d.distRoot(), PLAYWRIGHT_AUTH_DIR),
    testAnnounceDir: announceDir(),
    installRegistryDir: reg,
    personConfigDir: path.join(d.distRoot(), "config", "local"),
    edgeKeyDirs: [
      ...new Set([...ownEdgeDeny, ...others.flatMap((o) => o.edgeKeyDirs)]),
    ],
    distConfigFile: path.join(d.distRoot(), product().configFile),
    env: d.env,
    ...(bin ? { bin } : {}),
    ...(() => {
      const sub = effectiveSubagentModel(persona, cfg.subagents);
      return sub.model ? { subagentModel: sub.model } : {};
    })(),
    ...(cfg.subagents?.claudeAiConnectors ? { claudeAiConnectors: true } : {}),
    envHold: {
      ...agentEnvHold(d, cfg.envHold, id, ws),
      guard: cfg.envHold?.guard ?? true,
      mask: envMaskArgs(cfg.envHold ?? defaultEnvHold()),
    },
    ...(() => {
      try {
        const a = writeApiOnlyRules(d.stateDir());
        return a ? { apiOnly: a } : {};
      } catch {
        return {};
      }
    })(),
    rotateAfter: after,
    ...skillPacksFor(d, cfg, persona, id, runtimeId),
    ...hubSkillsAtLaunch(d, cfg, persona, ws, runtimeId),
    ...(perms.permission ? { permission: perms.permission } : {}),
    ...(perms.allow?.length ? { allow: [...perms.allow] } : {}),
    ...(isServerScope(ws) ? { denToolsAllowed: true } : {}),
    webUrl: safeWebUrl(d),
    attention: {
      base: d.denBase(),
      call: hookCallSettings(readUserConfig),
    },
  };
}

function hubSkillsAtLaunch(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  workspace: string,
  runtimeId: string | undefined,
): Pick<LaunchInput, "hubSkills"> {
  if (!runtimeId || !SKILL_PACK_RUNTIMES.includes(runtimeId)) return {};
  if (!cfg.hubSkills?.on) return {};
  const env = { ...process.env, ...d.env };
  const got = hubSkillsFor({
    stateDir: d.stateDir(),
    on: true,
    key: hubSkillsKey(cfg.hubSkills.url, readHubBinding(d.stateDir())?.company),
    workspace,
    persona,
    ownPlugins: personOwnPlugins(
      env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME ?? os.homedir(), ".claude"),
    ),
  });
  return got.plugins.length || got.withheld.length
    ? { hubSkills: { plugins: got.plugins, withheld: got.withheld } }
    : {};
}

export function skillPacksFor(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  persona: Persona,
  id: string,
  runtimeId: string | undefined,
): Pick<LaunchInput, "skillPacks"> {
  if (!runtimeId) return {};
  const env = { ...process.env, ...d.env };
  try {
    const got = agentSkillPacks({
      stateDir: d.stateDir(),
      runtimeId,
      install: readSkillPacksConfig(cfg.skillPacks?.den, cfg.skillPacks?.user),
      persona: persona.skillPacks,
      agent: cfg.agents[id]?.skillPacks,
      claudeConfigDir:
        env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME ?? os.homedir(), ".claude"),
    });
    return got.packs.length ? { skillPacks: got.packs } : {};
  } catch (e) {
    throw refused(`agent ${id}: ${(e as Error).message}`, [], 422);
  }
}

export function agentEnvHold(
  d: Pick<AgentsResolved, "stateDir" | "env"> & {
    workspaceEnvAllow?: (ws: string) => unknown;
  },
  s: EnvHoldSettings | undefined,
  id: string,
  ws: string,
): { on: boolean; hold: string[]; allow: string[]; own: string[] } {
  const settings = s ?? defaultEnvHold();
  const on = holdOnAtStart(readRecord(d.stateDir(), id), settings);
  let project: string[] = [];
  try {
    project = checkProjectEnvAllow(
      ws,
      (d.workspaceEnvAllow ?? workspaceEnvAllowOf)(ws),
    );
  } catch {
    project = [];
  }
  return {
    on,
    hold: on ? [...settings.hold] : [],
    allow: envAllowedFor(settings, id, project),
    own: [
      AGENT_ACTOR_ENV,
      ACTOR_TOKEN_FILE_ENV,
      ...Object.keys(installLocationEnv(d.env)),
    ],
  };
}

function rewriteEnvHold(
  d: Pick<AgentsResolved, "stateDir">,
  id: string,
  hold: { hold: string[]; allow: string[]; own: string[] },
  git: Record<string, string>,
): void {
  const filesDir = agentFilesDir(d.stateDir(), id);
  const file = path.join(filesDir, ENV_HOLD_FILE);
  if (!fs.existsSync(file)) return;
  writeRuntimeFiles(filesDir, {
    [file]: envHoldScript(hold.hold, hold.allow, hold.own, git),
  });
}

export function workspaceEnvAllowOf(ws: string): unknown {
  const e = workspaceEntryRaw(ws) as
    | { agents?: { env_allow?: unknown } }
    | undefined;
  return e?.agents?.env_allow;
}

export function launchModel(
  model: string | undefined,
  version: string | undefined,
): string | undefined {
  return version && version !== "latest" ? version : model;
}

export function catalogModel(
  runtimeId: string,
  model: string | undefined,
  version: string | undefined,
): { model: string; version: string } | null {
  if (!model) return null;
  const rt = getRuntime(runtimeId);
  const models = rt?.models?.() ?? [];
  if (!rt?.fullModel || models.some((m) => m.id === model)) return null;
  try {
    const c = checkModelChoice(
      { id: rt.id, models, fullModel: rt.fullModel },
      model,
      version ?? "latest",
    );
    return c.model && c.model !== model
      ? { model: c.model, version: c.version }
      : null;
  } catch {
    return null;
  }
}

export function healModel(d: AgentsResolved, rec: AgentRecord): AgentRecord {
  const c = catalogModel(rec.runtime, rec.model, rec.version);
  if (!c) return rec;
  const next = { ...rec, ...c };
  try {
    writeRecord(d.stateDir(), next);
  } catch {
    /* empty */
  }
  return next;
}

export function allowedFor(
  d: AgentsResolved,
  persona: Persona,
  extras: readonly string[],
): string[] {
  const preset = rolePreset(registries(d).roles, persona.role);
  return [...new Set([...preset, ...extras])];
}

export function launchAfter(rt: Runtime, input: LaunchInput): number {
  return rt.firstPrompt ? (input.rotateAfter ?? 0) : 0;
}

export function ptyOrRefuse(d: AgentsResolved): void {
  const pty = d.pty();
  if (!pty.available)
    throw refused(
      `${DEN_PTY_ID} is unavailable: ${pty.reason}`,
      [`\`${d.cli} doctor\` shows the session backend's state.`],
      503,
    );
}

export function launchOrThrow<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof LaunchError) throw refused(e.message, [], 422);
    throw e;
  }
}

export function measureInstructions(
  d: AgentsResolved,
  rt: Runtime,
  at: { cwd: string; filesDir: string; model?: string; version?: string },
): string[] {
  if (!rt.instructionFiles) return [];
  const env = d.env;
  try {
    const s = d.contextWatch();
    const c = instructionCheck(rt.instructionFiles(at.cwd, env), at.cwd, {
      sharePercent: s.sharePercent,
      contextTokens: contextTokensFor(at.model, at.version, s.contextTokens),
      home: env.HOME,
    });
    writeInstructionCheck(at.filesDir, c);
    return c.over ? [instructionWarning(c)] : [];
  } catch {
    return [];
  }
}

export interface Started {
  rec: AgentRecord;
  info: SessionInfo;
  warnings: string[];
  early: EarlyExit | null;
}

export interface StartRequest {
  workspace: string;
  persona: string;
  runtime?: string;
  model?: string;
  id?: string;
  version?: string;
  permission?: string;
  allow?: unknown;
  name?: unknown;
  folder?: string;
  strict?: boolean;
  repo?: string | null;
}

export function workspacePermissionOf(
  d: AgentsResolved,
  ws: string,
): PermissionIntent | undefined {
  const v = d.workspacePermission(ws);
  if (v === undefined || v === null) return undefined;
  try {
    return checkIntent(v, workspacePermissionKey(ws));
  } catch (e) {
    throw usage(`agents start: ${(e as Error).message}`);
  }
}

export function installPermissionOf(
  d: AgentsResolved,
): PermissionIntent | undefined {
  const v = d.installPermission();
  if (v === undefined || v === null) return undefined;
  try {
    return checkIntent(v, "agents.default_mode");
  } catch (e) {
    throw usage(`agents start: ${(e as Error).message}`);
  }
}

export function followedPermissionOf(
  d: AgentsResolved,
  ws: string,
): PermissionIntent | undefined {
  return workspacePermissionOf(d, ws) ?? installPermissionOf(d);
}

interface Choices {
  model?: string;
  version: string;
  permission?: PermissionIntent;
  extras: string[];
  overrides: Override[];
}

function startChoices(
  req: StartRequest,
  persona: Persona,
  rt: Runtime,
  wsPermission?: PermissionIntent,
): Choices {
  const where = "agents start";
  const models = rt.models?.() ?? [];
  const overrides: Override[] = [];
  const personaRt = persona.runtime ?? DEFAULT_RUNTIME_ID;
  if (req.runtime && req.runtime !== personaRt) overrides.push("runtime");
  const sameRt = rt.id === personaRt;
  const personaModel = sameRt ? persona.model : undefined;
  const personaVersion = (sameRt && persona.version) || "latest";
  let model = req.model ?? personaModel;
  let version =
    req.version ??
    (req.model === undefined || req.model === personaModel
      ? personaVersion
      : "latest");
  if (req.model !== undefined && req.strict && !models.length)
    throw usage(`${where}: ${rt.id} takes no model choice from Den`);
  if (req.version !== undefined && req.version !== "latest" && !models.length)
    throw usage(`${where}: ${rt.id} takes no model version from Den`);
  if (
    models.length &&
    (req.strict || req.version !== undefined) &&
    (req.model !== undefined || req.version !== undefined)
  )
    try {
      const c = checkModelChoice(
        { id: rt.id, models, fullModel: rt.fullModel },
        model,
        version,
      );
      model = c.model;
      version = c.version;
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
  const named = catalogModel(rt.id, model, version);
  if (named) {
    model = named.model;
    version = named.version;
  }
  if (req.model !== undefined && req.model !== personaModel)
    overrides.push("model");
  if (version !== personaVersion) overrides.push("version");
  let permission: PermissionIntent | undefined;
  if (req.permission !== undefined) {
    try {
      permission = checkIntent(req.permission, "permission");
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
    if (!rt.permissions)
      throw usage(
        `${where}: ${rt.id} can't take a permission mode from Den yet`,
      );
    if (permission !== intentOf(persona.permissionMode))
      overrides.push("permission");
  } else if (rt.permissions) {
    permission = resolveMode({
      project: wsPermission,
      persona: persona.permissionMode,
    }).mode;
  }
  let extras = persona.allowedCommands;
  if (req.allow !== undefined) {
    try {
      extras = checkCommands(req.allow, "allow");
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
    if (extras.length && !rt.permissions)
      throw usage(
        `${where}: ${rt.id} can't take allowed commands from Den yet`,
      );
    const same =
      extras.length === persona.allowedCommands.length &&
      extras.every((c) => persona.allowedCommands.includes(c));
    if (!same) overrides.push("allow");
  }
  return {
    ...(model ? { model } : {}),
    version,
    ...(permission ? { permission } : {}),
    extras: [...extras],
    overrides,
  };
}

interface StartMore {
  firstPrompt?: string;
  rotations?: AgentRecord["rotations"];
  beforeLaunch?: () => void;
  bringIn?: { token: string; cwd: string; outside?: boolean };
}

export function startFolder(
  d: AgentsResolved,
  ws: string,
  folder: string,
  recorded?: string,
): string {
  const where = "agents start";
  if (typeof folder !== "string" || !folder.trim() || folder.length > 4096)
    throw usage(`${where}: folder must be a path`);
  const dir = path.resolve(d.workspaceDir(ws), folder.trim());
  let real: string;
  try {
    real = fs.realpathSync(dir);
  } catch {
    throw usage(`${where}: folder ${dir} does not exist`, 404);
  }
  if (!fs.statSync(real).isDirectory())
    throw usage(`${where}: folder ${dir} is not a directory`);
  if (!inScope(real, d.workspaceFolders(ws, ownFolder(real, recorded))))
    throw refused(
      `${where}: folder ${dir} is not inside project ${ws}`,
      [],
      403,
    );
  return real;
}

export async function startAgent(
  d: AgentsResolved,
  req: StartRequest,
  more: StartMore = {},
): Promise<Started> {
  const where = "agents start";
  const ws = checkWorkspaceName(where, req.workspace);
  if (!d.workspaceExists(ws))
    throw usage(`${where}: project "${ws}" does not exist`, 404);
  const cfg = agentsConfig(d);
  const all = personas(d, cfg, ws);
  const relaunched = more.rotations && readRecord(d.stateDir(), req.id!);
  const persona = relaunched
    ? personaFor(d, relaunched, all)
    : all.get(req.persona);
  if (!persona)
    throw usage(
      `${where}: no persona "${req.persona}" (personas: ${[...all.keys()].sort().join(", ")})`,
    );
  let given: string | null = null;
  if (req.name !== undefined)
    try {
      given = checkDisplayName(req.name);
    } catch (e) {
      throw usage(`${where}: ${(e as Error).message}`);
    }
  const id =
    req.id ??
    (given ? await namedId(d, given, ws) : null) ??
    defaultId(d.stateDir(), persona.id, ws);
  checkId(where, id);
  if (id === SERVER_AGENT_ID && !isServerScope(ws))
    throw refused(
      `${where}: "${SERVER_AGENT_ID}" is Den's own agent's id; give this one another --id`,
    );
  return lockAgent(d, id, async () => {
    syncCatalog(d);
    const rt = runtimeFor(req.runtime ?? persona.runtime ?? DEFAULT_RUNTIME_ID);
    const det = await availableOrRefuse(d, rt, ws);
    const ch = startChoices(req, persona, rt, followedPermissionOf(d, ws));
    const model = launchModel(ch.model, ch.version);

    const prev = readRecord(d.stateDir(), id);
    if (prev && prev.workspace !== ws)
      throw refused(
        `agent ${id} belongs to project ${prev.workspace}; give this one another --id`,
      );
    const home =
      req.folder === undefined && !more.bringIn && !isServerScope(ws)
        ? defaultAgentFolder(d, ws, req.repo, prev)
        : undefined;
    ptyOrRefuse(d);
    const allow = allowedFor(d, persona, ch.extras);
    const peerName = peerSessionName(d.cli, ws, {
      id,
      displayName: given ?? prev?.displayName ?? persona.displayName,
    });
    const base = launchInput(
      d,
      cfg,
      persona,
      ws,
      id,
      model,
      det.path,
      undefined,
      {
        ...(ch.permission ? { permission: ch.permission } : {}),
        ...(rt.permissions ? { allow } : {}),
      },
      rt.id,
    );
    const hub = await agentHub(d, ws);
    const input = {
      ...base,
      ...(hub ? { mcp: { ...base.mcp, hub } } : {}),
      sessionLabel: peerName,
      ...(more.firstPrompt ? { firstPrompt: more.firstPrompt } : {}),
      ...(!more.bringIn && (req.folder ?? home) !== undefined
        ? { worktree: startFolder(d, ws, req.folder ?? home!, prev?.cwd) }
        : {}),
      ...(more.bringIn
        ? { worktree: more.bringIn.cwd, resumeToken: more.bringIn.token }
        : {}),
    };
    const unexpressed =
      !rt.permissions && allow.length
        ? [
            `${rt.id} can't take allowed commands from Den yet: ${allow.join(", ")} not applied (it asks as usual)`,
          ]
        : [];

    return withClient(d, async (c) => {
      const sessions = await c.list();
      const old = prev ? sessionOf(sessions, prev) : undefined;
      if (old && !old.exited)
        throw new AgentError(`agent ${id} is running (${old.name})`, {
          status: 409,
          hints: [`Attach: ${d.cli} sessions attach ${old.name}`],
          running: { id, sessionId: old.ref.id },
        });
      const out = more.bringIn
        ? { ...broughtIn(rt, input), resumeToken: more.bringIn.token }
        : launchOrThrow(() => rt.launch(input));
      more.beforeLaunch?.();
      if (fs.existsSync(handoffFile(input.filesDir)))
        archiveHandoff(
          input.filesDir,
          `${new Date().toISOString().replace(/[:.]/g, "-")}-unused`,
        );
      writeRuntimeFiles(input.filesDir, out.files);
      launchRotation(input.filesDir, out.resumeToken, launchAfter(rt, input));
      const sized = measureInstructions(d, rt, {
        cwd: input.worktree,
        filesDir: input.filesDir,
        model: ch.model,
        version: ch.version,
      });
      const { rec, info, signInWarning, sandboxWarning, signingWarning } =
        await startSession(
          d,
          c,
          {
            rec: {
              id,
              ...recordedPersonaFields(persona),
              runtime: rt.id,
              ...(ch.model ? { model: ch.model } : {}),
              ...(ch.model ? { version: ch.version } : {}),
              ...(ch.permission ? { permission: ch.permission } : {}),
              ...(req.allow !== undefined ? { allow: ch.extras } : {}),
              ...(ch.overrides.length ? { overrides: ch.overrides } : {}),
              ...subagentsField(rt, persona, cfg),
              skillPackDirs: (input.skillPacks ?? []).map((x) => x.dir),
              workspace: ws,
              cwd: input.worktree,
              ...linkFields(d, ws, input.worktree, req.repo, prev),
              sessionName: sessionName(d.dist, ws, id),
              peerName,
              ...(given
                ? {
                    displayName: given,
                    displayNameAt: new Date().toISOString(),
                  }
                : prev?.displayName
                  ? {
                      displayName: prev.displayName,
                      ...(prev.displayNameAt
                        ? { displayNameAt: prev.displayNameAt }
                        : {}),
                    }
                  : persona.displayName
                    ? { displayName: persona.displayName }
                    : {}),
              ...(out.resumeToken
                ? { resumeToken: out.resumeToken, launched: true }
                : {}),
              ...(more.bringIn
                ? { broughtInAt: new Date().toISOString() }
                : {}),
              ...(auditVia() === "test-person" && !more.bringIn
                ? { testBed: true as const }
                : {}),
              ...(more.bringIn?.outside ? { outside: true } : {}),
            },
            argv: out.argv,
            env: out.env,
            passthrough: rt.envPassthrough,
            launchEnv: rt.launchEnv,
            tokenEnv: rt.signInTokenEnv,
            grants: cfg.agents[id]?.grants ?? [],
            ...binDirOf(det),
          },
          old,
          more.rotations?.length ? { rotations: more.rotations } : {},
        );
      if (!hub) {
        const why = d.hubProblem();
        if (why)
          noteHubMcpInit(d.stateDir(), rec.id, {
            ok: false,
            error: "Den couldn't read its Hub token",
          });
      }
      const early = await exitedAtOnce(d, c, info);
      return {
        rec,
        info,
        warnings: [
          ...(out.warnings ?? []),
          ...unexpressed,
          ...sized,
          ...(signInWarning ? [signInWarning] : []),
          ...(sandboxWarning ? [sandboxWarning] : []),
          ...(signingWarning ? [signingWarning] : []),
        ],
        early,
      };
    });
  });
}

function broughtIn(
  rt: Runtime,
  input: LaunchInput,
): Omit<LaunchOutput, "resumeToken"> {
  const out = launchOrThrow(() => rt.resume?.(input) ?? null);
  if (!out) throw refused(`${rt.id} can't continue a conversation`);
  return out;
}
