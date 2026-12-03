import { readEdgeWatchState } from "../edge/watch.js";
import { MEMORY_NOT_MEASURED_WORDS } from "../gate/rules.js";
import { fixturePersonPath } from "../test-installs/fixture-person.js";
import { readFixtureMadeBy } from "../test-installs/fixture-setup-secret.js";
import { parseProjectMcpServers } from "../shared/agents/project-mcp.js";
import * as fs from "fs";
import * as path from "path";
import { rankFindings, readWebUrl } from "../edge/web-url.js";
import { loopbackRefusal } from "../edge/web-url-check.js";
import { pushContact } from "../notifications/push-contact.js";
import chalk from "chalk";
import { envHoldLines, shellEnvNames } from "./doctor-env-hold.js";
import { wouldHold } from "../shared/agents/env-hold-rollout.js";
import { checkProjectEnvAllow } from "../shared/agents/env-hold.js";
import { listRecords as listAgentRecords } from "../shared/agents/records.js";
import { workspaceEntryRaw } from "../projects/environment-manager/workspaces.js";
import {
  agentsKeepRunningAfterLogout,
  readAgentsConfig,
  readDenConfig,
  readUserConfig,
  readServerAgentConfig,
  type UserConfig,
  readMcpConfig,
  sectionConfigError,
  agentsUserDrift,
  type DenConfig,
} from "../shared/den-config.js";
import type { ConfigError } from "../shared/config-error.js";
import {
  pinNotes,
  pinProjectsOf,
  type PinProjects,
} from "../shared/shell-pins.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import {
  projectRepoDirs,
  projectRepoDirsOf,
} from "../projects/project-repo-dirs.js";
import {
  PLAYWRIGHT_AUTH_DIR,
  REPO_SECRETS_FILE,
} from "../secrets/credential-paths.js";
import {
  checkAgentSigning,
  agentKeyInForce,
  signingKeyAddLine,
  signingReadFiles,
  type AgentGitSettings,
  type SigningCheck,
} from "../shared/agents/git-signing.js";
import { approvalsState } from "../mcp/tools.js";
import { getDistRoot, getStateDir } from "../shared/paths.js";
import {
  ownStateDirProblem,
  stateDirShared,
} from "../secrets/state-folder.js";
import {
  bothSpellings,
  readRulesCover,
  repoSecretDenyRules,
  stateDirDenyRules,
} from "../shared/agents/den-claude.js";
import {
  isRegistered,
  listOtherInstalls,
  registryDir,
} from "../shared/install-registry.js";
import { AUDIT_FILE } from "../logs-audit/audit-file.js";
import {
  AUDIT_INTAKE_DIR,
  AUDIT_PERSON_QUEUE_DIR,
  QUEUE_DROPPED_VERB,
  readAuditRows,
} from "../logs-audit/audit-queue.js";
import { DEN_PROCS_DIR, pidAlive } from "../sign-in/den-procs.js";
import {
  SIGNIN_REQUEST_VERB,
  signinRequestCounts,
} from "../sign-in/signin-request-count.js";
import {
  SESSION_SIGNING_DIR,
  sandboxFor,
  sandboxHidesFile,
  sandboxSetting,
} from "../shared/agents/sandbox.js";
import { agentSandboxInput, agentsMayReadTrail } from "../agents/agent-ops.js";
import { localDateTime } from "../shared/local-time.js";
import {
  readRestartsWaiting,
  type RestartsWaiting,
} from "../shared/agents/restarts-waiting.js";
import {
  readTestResolveState,
  testResolveDoctorLine,
} from "../test-installs/test-resolve.js";
import { listDaemons } from "../projects/environment-manager/service-runner.js";
import {
  containerRuntimeOnPath,
  readLastRestore,
  restoreDoctorLine,
  runtimeMissingDoctorLine,
  servicesRestoreOnBoot,
} from "../projects/environment-manager/restore-on-boot.js";
import {
  deliveryAlert,
  readDeliveryHealth,
  TROUBLE_TEXT,
} from "../hub-link/hub-delivery.js";
import {
  lostFiles,
  lostMarkLines,
} from "../shared/agents/guardrails/lost-marks.js";
import {
  readCheckState,
  selfUpdateSummary,
  type CheckState,
} from "../updates/update-check-state.js";
import { product } from "../shared/product.js";
import { listRecords, type AgentRecord } from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import {
  contextTokensFor,
  contextWatchSettings,
  instructionCheck,
  instructionWarning,
  sizeText,
  type ContextWatchSettings,
} from "../shared/agents/context-watch.js";
import { eventsFile } from "../logs-audit/dev-metrics/emit.js";
import { pollingWarnings } from "../logs-audit/dev-metrics/polling.js";
import { readBrand } from "../shared/brand.js";
import { hasEdgeBlock, readEdgeConfig } from "../edge/config.js";
import {
  cliLanguage,
  edgeUncheckedLine,
  isEdgeAddress,
  statedAddress,
} from "../edge/address-check.js";
import {
  edgeTrustHeld,
  proofIsCurrent,
  readEdgeProof,
} from "../edge/proof.js";
import { getActiveWorkspaces } from "../projects/environment-manager/workspaces.js";
import {
  edgeProofRotation,
  readEdgeDynamic,
  stacksWithGeneratedSecrets,
} from "../edge/runtime.js";
import { edgeDomains, edgeImageCheck } from "../edge/render.js";
import {
  bridgeLine,
  readBridgeState,
} from "../edge/bridge-listen.js";
import {
  edgeAccessHealthy,
  edgeAccessWarnings,
} from "../edge/access-sweep.js";
import { edgeTlsWarnings, tlsStrategyFor } from "../edge/tls.js";
import {
  describeOpTokenSource,
  opTokenSourceProblem,
  parseOpTokenSource,
  readSecretsConfig,
  resolveProviderName,
  secretsStatus,
  type SecretsConfig,
} from "../secrets/stores/index.js";
import {
  DEN_PTY_ID,
  SESSION_BACKEND_KIND,
} from "../sessions/den-pty.js";
import {
  getStrategy,
  strategyIds,
  strategyKinds,
} from "../shared/strategies/registry.js";
import {
  DEFAULT_RUNTIME_ID,
  RUNTIME_KIND,
} from "../shared/agents/runtimes.js";
import {
  ADDRESS_SETTINGS_LINK,
  defaultOnboardDeps,
  onboardingChecks,
  runnableCli,
  type OnboardCheck,
  type OnboardDeps,
} from "./doctor-onboard.js";
import { printJson } from "../shared/cli/json-out.js";
import {
  pinDoctorText,
  readPinRecord,
  type PinRecord,
} from "../updates/pin-record.js";
import { ownerCheck, ownerLine } from "./doctor-owner.js";
import { skillPackLines } from "./doctor-skill-packs.js";
import {
  formatWhere,
  launchdJobPid,
  serviceJobState,
  whereRows,
  type WhereDeps,
  type WhereRow,
} from "./doctor-where.js";
import { hostLabel } from "../projects/service-command.js";
import { denWebBase } from "../edge/web-dial.js";

export interface DoctorRow {
  kind: string;
  selected: string;
  implicit: boolean;
  available: boolean;
  reason?: string;
  problem: boolean;
  warnings: string[];
  notes?: string[];
  idle?: true;
  code?: string;
  edgeImage?: import("../edge/render.js").EdgeImageKind;
}

export interface DoctorRowsOpts {
  agents?: () => number;
}

type Selector = (
  env: NodeJS.ProcessEnv,
  o: Required<DoctorRowsOpts>,
) => DoctorRow;

const idleIf = (b: boolean): { idle?: true } => (b ? { idle: true } : {});

const SELECTORS: Record<string, Selector> = {
  secrets(env) {
    let cfg: SecretsConfig;
    try {
      cfg = readSecretsConfig();
    } catch (err) {
      return {
        kind: "secrets",
        selected: "",
        implicit: false,
        available: false,
        reason: (err as Error).message,
        problem: true,
        warnings: [],
      };
    }
    const st = secretsStatus(cfg, env);
    return {
      kind: "secrets",
      selected: st.backend,
      implicit: st.implicit,
      available: st.detect.available,
      reason: st.detect.reason,
      problem: !st.detect.available && !st.implicit,
      warnings: [],
      ...idleIf(st.implicit && !st.detect.available),
    };
  },
  tls(env) {
    if (!hasEdgeBlock())
      return {
        kind: "tls",
        selected: "none",
        implicit: false,
        available: true,
        reason: "no edge: block",
        problem: false,
        warnings: [],
        code: "no_edge",
      };
    try {
      const cfg = readEdgeConfig();
      const d = tlsStrategyFor(cfg).detect(env);
      const image = edgeImageCheck(cfg);
      return {
        kind: "tls",
        selected: cfg.tls.strategy,
        implicit: cfg.tlsFrom === "implicit",
        available: d.available,
        reason: d.reason,
        problem: !d.available,
        warnings: [
          ...edgeTlsWarnings(cfg),
          ...edgeAccessWarnings(cfg),
          ...(image.status === "warn" ? [image.detail] : []),
        ],
        notes: [
          image.status === "ok" ? image.detail : null,
          edgeAccessHealthy(cfg),
        ].filter((n): n is string => !!n),
        edgeImage: image.image,
      };
    } catch (err) {
      return {
        kind: "tls",
        selected: "",
        implicit: false,
        available: false,
        reason: (err as Error).message,
        problem: true,
        warnings: [],
      };
    }
  },
  [SESSION_BACKEND_KIND](env, o) {
    const d = getStrategy(SESSION_BACKEND_KIND, DEN_PTY_ID)?.detect(env) ?? {
      available: false,
      reason: "not registered",
    };
    return {
      kind: SESSION_BACKEND_KIND,
      selected: DEN_PTY_ID,
      implicit: true,
      available: d.available,
      reason: d.reason,
      problem: false,
      warnings: [],
      ...idleIf(!d.available && o.agents() === 0),
    };
  },
  [RUNTIME_KIND](env, o) {
    const d = getStrategy(RUNTIME_KIND, DEFAULT_RUNTIME_ID)?.detect(env) ?? {
      available: false,
      reason: "not registered",
    };
    return {
      kind: RUNTIME_KIND,
      selected: DEFAULT_RUNTIME_ID,
      implicit: true,
      available: d.available,
      reason: d.reason,
      problem: false,
      warnings: [],
      ...idleIf(!d.available && o.agents() === 0),
    };
  },
};

export function doctorRows(
  env: NodeJS.ProcessEnv = process.env,
  opts: DoctorRowsOpts = {},
): DoctorRow[] {
  let counted: number | undefined;
  const o: Required<DoctorRowsOpts> = {
    agents:
      opts.agents ??
      (() => {
        if (counted === undefined)
          try {
            counted = listRecords(getStateDir()).length;
          } catch {
            counted = 1;
          }
        return counted;
      }),
  };
  const kinds = strategyKinds();
  const ordered = [
    ...Object.keys(SELECTORS).filter((k) => kinds.includes(k)),
    ...kinds.filter((k) => !(k in SELECTORS)),
  ];
  const rows = ordered.map(
    (kind) => SELECTORS[kind]?.(env, o) ?? everyStrategyRow(kind, env),
  );
  const op = onePasswordTokenRow(env);
  if (op) rows.splice(rows.findIndex((r) => r.kind === "secrets") + 1, 0, op);
  return rows;
}

function everyStrategyRow(kind: string, env: NodeJS.ProcessEnv): DoctorRow {
  const ids = strategyIds(kind);
  const found: { available: boolean; reason?: string; threw?: true }[] =
    ids.map((id) => {
      try {
        return getStrategy(kind, id)?.detect(env) ?? { available: false };
      } catch (e) {
        return {
          available: false,
          reason: (e as Error).message,
          threw: true as const,
        };
      }
    });
  const available = found.some((d) => d.available);
  return {
    kind,
    selected: ids.join(", "),
    implicit: true,
    available,
    reason: available
      ? undefined
      : found
          .map((d) => d.reason)
          .filter(Boolean)
          .join("; ") || undefined,
    problem: false,
    warnings: [],
    ...idleIf(!available && !found.some((d) => d.threw)),
  };
}

function onePasswordTokenRow(env: NodeJS.ProcessEnv): DoctorRow | null {
  try {
    const cfg = readSecretsConfig();
    if (resolveProviderName(cfg, env) !== "1password") return null;
    const src = parseOpTokenSource(cfg.onepassword?.token);
    const why = opTokenSourceProblem(src, { env });
    if (!why) return null;
    return {
      kind: "1password",
      selected: describeOpTokenSource(src),
      implicit: false,
      available: false,
      reason:
        "this process has no service-account token. Set secrets.onepassword.token.",
      problem: false,
      warnings: [why],
    };
  } catch {
    return null;
  }
}

export function formatDoctor(rows: DoctorRow[], title: string): string[] {
  const lines = [chalk.bold(`${title} doctor: strategies`), ""];
  const width = Math.max(...rows.map((r) => r.kind.length));
  const selOf = (r: DoctorRow) =>
    r.selected
      ? `${r.selected}${r.implicit ? " (implicit)" : ""}`
      : "(invalid config)";
  const selWidth = Math.max(20, ...rows.map((r) => selOf(r).length));
  for (const r of rows) {
    const sel = selOf(r);
    const state = r.available
      ? chalk.green("✓ available")
      : r.idle
        ? chalk.dim("– not in use yet")
        : (r.problem ? chalk.red : chalk.yellow)("✗ unavailable");
    lines.push(
      `  ${r.kind.padEnd(width)}  ${sel.padEnd(selWidth)} ${state}${r.reason ? `: ${r.reason}` : ""}`,
    );
    for (const n of r.notes ?? []) lines.push(chalk.green(`    ✓ ${n}`));
    for (const w of r.warnings) lines.push(chalk.yellow(`    ⚠ ${w}`));
  }
  return lines;
}

export function agentsConfigured(
  config: DenConfig | null,
  stateDir: string,
): boolean {
  const raw = config?.agents as unknown;
  if (raw && typeof raw === "object" && Object.keys(raw).length) return true;
  try {
    return listRecords(stateDir).length > 0;
  } catch {
    return false;
  }
}

export function approvalsLines(read: () => boolean): {
  lines: string[];
  problem: boolean;
} {
  try {
    const state = approvalsState({ approvals: read() });
    return { lines: ["", `  ℹ MCP ${state}`], problem: false };
  } catch (err) {
    return {
      lines: ["", chalk.red(`  ✗ MCP ${(err as Error).message}`)],
      problem: true,
    };
  }
}

export function restartsWaitingLines(
  read: () => RestartsWaiting | null,
): string[] {
  const w = read();
  if (!w || w.waiting <= 0) return [];
  const names = w.ids.slice(0, 5).join(", ");
  const more = w.ids.length > 5 ? ` and ${w.ids.length - 5} more` : "";
  return [
    "",
    `  ℹ ${w.waiting} agent${w.waiting === 1 ? "" : "s"} waiting to restart, a few at a time (as of ${localDateTime(w.at)}): ${names}${more}`,
  ];
}

export function doctorNotes(cli: string, configured: boolean): string[] {
  return configured
    ? [
        "",
        `  ℹ agents are configured or have run here: run \`${cli} doctor --probe\` to verify agent env isolation`,
      ]
    : [];
}

export function pollingLines(file: string, title: string): string[] {
  const warnings = pollingWarnings(file);
  if (!warnings.length) return [];
  return [
    "",
    chalk.bold(`${title} doctor: dev-metrics (local, never sent)`),
    "",
    ...warnings.map((w) => chalk.yellow(`  ⚠ ${w}`)),
  ];
}

function readConfigOrNull(): DenConfig | null {
  try {
    return readDenConfig();
  } catch {
    return null;
  }
}

export function strategyCheck(r: DoctorRow): OnboardCheck {
  const sel = r.selected
    ? `${r.selected}${r.implicit ? " (implicit)" : ""}`
    : "(invalid config)";
  const why = r.reason ? `: ${r.reason}` : "";
  return {
    id: `strategy:${r.kind}`,
    status: r.problem
      ? "fail"
      : (!r.available && !r.idle) || r.warnings.length
        ? "warn"
        : "ok",
    detail: `${sel} ${r.available ? "available" : r.idle ? "not in use yet, unavailable" : "unavailable"}${why}${r.warnings.length ? ` (${r.warnings.join("; ")})` : ""}`,
    ...(r.notes?.length ? { notes: [...r.notes] } : {}),
    code:
      r.code ??
      (!r.selected
        ? "config_error"
        : r.available
          ? "available"
          : r.idle
            ? "idle"
            : "unavailable"),
    ...(r.edgeImage ? { edgeImage: r.edgeImage } : {}),
  };
}

export async function doctorJson(
  deps: OnboardDeps,
  rows: DoctorRow[] = doctorRows(),
  owner: () => Promise<OnboardCheck> = () => ownerCheck(),
): Promise<{ ok: boolean; checks: OnboardCheck[] }> {
  const checks = [
    ...(await onboardingChecks(deps)),
    ...rows.map(strategyCheck),
    await owner(),
  ];
  return { ok: !checks.some((c) => c.status === "fail"), checks };
}

type CatalogEntry = import("../shared/agents/catalog.js").CatalogEntry;

export async function defaultWhereDeps(): Promise<WhereDeps> {
  const os = await import("os");
  const {
    readDenConfig: cfg,
    readWebServiceConfig,
    readAgentsConfig,
    configuredRuntimeCatalog,
  } = await import("../shared/den-config.js");
  const { BUILTIN_CATALOG } = await import("../shared/agents/catalog.js");
  const { listRecords } = await import("../shared/agents/records.js");
  const { agentsWithoutSignIn } =
    await import("../shared/agents/signin-token.js");
  const { readWebPort } = await import("../edge/config.js");
  const { getDistRoot } = await import("../shared/paths.js");
  const { connectHost } = await import("../sessions/client.js");
  const { sessionPaths } = await import("../sessions/paths.js");
  return {
    cli: product().cli,
    platform: process.platform,
    server: async () => {
      const port = readWebPort(getDistRoot());
      const res = await fetch(`${denWebBase(port)}/api/server-info`, {
        signal: AbortSignal.timeout(1500),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { launchd?: string | null };
      return { launchd: body.launchd ?? null };
    },
    host: async () => {
      const c = await connectHost(sessionPaths(getStateDir()).socket);
      try {
        return {
          launchd: c.hostLaunchd,
          pid: c.hostPid,
          startedAt: c.hostStartedAt || undefined,
          access: await c.access().catch(() => null),
        };
      } finally {
        c.close();
      }
    },
    service: () => {
      try {
        const { label } = readWebServiceConfig(
          cfg(),
          getDistRoot(),
          os.homedir(),
        );
        return serviceJobState(label, os.homedir(), process.getuid?.() ?? 0);
      } catch {
        return null;
      }
    },
    hostJob: () => {
      try {
        const { label } = readWebServiceConfig(
          cfg(),
          getDistRoot(),
          os.homedir(),
        );
        const host = hostLabel(label);
        const job = serviceJobState(
          host,
          os.homedir(),
          process.getuid?.() ?? 0,
        );
        return job?.state === "loaded" ? launchdJobPid(job.domain, host) : null;
      } catch {
        return null;
      }
    },
    hostJobInstalled: () => {
      try {
        const { label } = readWebServiceConfig(
          cfg(),
          getDistRoot(),
          os.homedir(),
        );
        const job = serviceJobState(
          hostLabel(label),
          os.homedir(),
          process.getuid?.() ?? 0,
        );
        return !!job && job.state !== "not-loaded";
      } catch {
        return true;
      }
    },
    signIn: async () => {
      const { agentTokenStatus } =
        await import("../shared/agents/signin-token.js");
      return agentTokenStatus({
        env: { DEN_AGENT_SIGNIN: "token" },
        stateDir: getStateDir(),
        probe: true,
      });
    },
    signInPicks: async () => {
      const [
        { signInPicks },
        { agentTokenRef, readAgentToken },
        { runtimeIds },
      ] = await Promise.all([
        import("../shared/agents/signin-accounts.js"),
        import("../shared/agents/signin-token.js"),
        import("../shared/agents/runtimes.js"),
      ]);
      return signInPicks({
        stateDir: getStateDir(),
        runtimeIds: runtimeIds(),
        read: (name) =>
          readAgentToken({
            ref: () => agentTokenRef(undefined, undefined, name),
          }),
      });
    },
    noSignIn: () => {
      let extra: CatalogEntry[] = [];
      try {
        const dist = readAgentsConfig(cfg()).runtimeCatalog;
        extra = [
          ...dist,
          ...configuredRuntimeCatalog([
            ...BUILTIN_CATALOG.map((e) => e.id),
            ...dist.map((e) => e.id),
          ]),
        ];
      } catch {
        extra = [];
      }
      return agentsWithoutSignIn(listRecords(getStateDir()), [
        ...BUILTIN_CATALOG,
        ...extra,
      ]);
    },
    keepSetting: () => agentsKeepRunningAfterLogout(),
  };
}

export function whereCheck(r: WhereRow): OnboardCheck {
  return {
    id: `where:${r.what.replace(" ", "-")}`,
    status: r.status === "info" ? "ok" : r.status,
    detail: `${r.session}${r.detail ? `: ${r.detail}` : ""}`,
    ...(r.code ? { code: r.code } : {}),
  };
}

async function safeStackClashes(): Promise<
  import("../projects/stacks/status.js").ProjectClash[]
> {
  try {
    const { stackProjectClashes } =
      await import("../projects/stacks/status.js");
    return stackProjectClashes();
  } catch {
    return [];
  }
}

export function stackClashLines(
  clashes: import("../projects/stacks/status.js").ProjectClash[],
  title: string,
  cli: string,
): { lines: string[]; check?: OnboardCheck } {
  if (!clashes.length) return { lines: [] };
  const each = clashes.map((c) =>
    c.stacks.length > 1
      ? `Compose project "${c.project}" is the name of ${c.stacks.length} stacks: ${c.stacks.join(", ")}. Give each a compose.name of its own in its repo's .den.yml.`
      : `Compose project "${c.project}" (stack ${c.stacks[0]}) is running containers ${cli} didn't start: ${c.foreign.slice(0, 5).join(", ")}${c.foreign.length > 5 ? ` and ${c.foreign.length - 5} more` : ""}. Its up, down and restart are refused. Give the stack a compose.name of its own in its repo's .den.yml.`,
  );
  return {
    lines: [
      "",
      `${title} doctor: stacks`,
      "",
      ...each.map((l) => `  stacks  ⚠  ${l}`),
    ],
    check: { id: "stacks:projects", status: "warn", detail: each.join(" ") },
  };
}

export function hubLines(
  st: import("../hub-link/hub.js").HubStatus,
  title: string,
): { lines: string[]; problem: boolean; check?: OnboardCheck } {
  if (!st.configured) return { lines: [], problem: false };
  const who = [
    st.team && `company ${st.team}`,
    st.label && `install ${st.label}`,
    st.role && `role ${st.role}`,
  ]
    .filter(Boolean)
    .join(", ");
  const fix =
    st.state === "no_token" || st.state === "rejected"
      ? ` (Settings › Hub: ${st.state === "rejected" ? "Reconnect" : "Connect"})`
      : "";
  const legacy =
    st.connected && st.legacy
      ? "; on an older Hub token kept where Den can't replace it (Settings › Hub: Reconnect)"
      : "";
  const detail = st.connected
    ? `${st.url}: connected${who ? ` (${who})` : ""}${legacy}`
    : `${st.url || "hub.url"}: not connected: ${st.problem ?? "no answer"}${fix}`;
  const good = st.connected && !legacy;
  return {
    lines: [
      "",
      `${title} doctor: Hub`,
      "",
      `  hub  ${good ? "✓" : "⚠"}  ${detail}`,
      ...("deliveryLoopIgnored" in st && st.deliveryLoopIgnored
        ? [`  hub loop  ⚠  ${st.deliveryLoopIgnored}`]
        : []),
    ],
    problem: false,
    check: { id: "hub", status: good ? "ok" : "warn", detail },
  };
}

function agoText(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 120) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export function hubDeliveryLines(
  h: import("../hub-link/hub-delivery.js").DeliveryHealth | null,
  now: number,
  minutes: number,
  journal:
    | import("../hub-link/hub-delivery-journal.js").JournalSummary
    | null = null,
): { lines: string[]; problem: boolean; check?: OnboardCheck } {
  if (!h) return { lines: [], problem: false };
  const alert = deliveryAlert(h, now, minutes);
  const parts = [
    `${h.url ?? "Hub"}: ${h.streamOpen ? "stream open" : "stream not open"}`,
    h.lastOkAt === null
      ? "no good read yet"
      : `last good read ${agoText(now - h.lastOkAt)}`,
    h.lastDeliveryAt === null
      ? "no comment yet"
      : `last comment ${agoText(now - h.lastDeliveryAt)}`,
  ];
  if (h.cursorAt != null)
    parts.push(`cursor moved ${agoText(now - h.cursorAt)}`);
  if (h.lastPoll)
    parts.push(
      `last list read ${agoText(now - h.lastPoll.at)}: ${
        h.lastPoll.ok ? `${h.lastPoll.count ?? 0} waiting` : h.lastPoll.error
      }`,
    );
  if (h.stale) parts.push(`${h.stale.waiting} waiting in Hub`);
  if (journal) {
    const words: [keyof typeof journal.counts, string][] = [
      ["typed", "typed"],
      ["done", "done"],
      ["held", "held"],
      ["passed", "passed over"],
      ["refused", "refused"],
      ["failed", "failed"],
      ["no-answer", "no answer"],
    ];
    const said = words
      .filter(([k]) => journal.counts[k])
      .map(([k, w]) => `${journal.counts[k]} ${w}`);
    parts.push(
      `last 24 h: ${said.length ? said.join(", ") : "none"}` +
        (journal.lastTypedAt !== null
          ? `, last typed ${agoText(now - journal.lastTypedAt)}`
          : "") +
        ` (log: ${journal.file})`,
    );
  }
  const detail = alert
    ? `Hub comments aren't arriving: ${TROUBLE_TEXT[alert]} (${parts.join("; ")})`
    : parts.join("; ");
  return {
    lines: [`  hub comments  ${alert ? "⚠" : "✓"}  ${detail}`],
    problem: false,
    check: { id: "hub:comments", status: alert ? "warn" : "ok", detail },
  };
}

async function githubWatchRow(): Promise<{
  lines: string[];
  check?: OnboardCheck;
}> {
  const { githubWatchLine, readWatchStatus } =
    await import("../github/watch/status-line.js");
  const l = githubWatchLine(readWatchStatus(getStateDir()));
  if (!l) return { lines: [] };
  return {
    lines: [`  github watch  ${l.ok ? "✓" : "⚠"}  ${l.text}`],
    check: { id: "github:watch", status: l.ok ? "ok" : "warn", detail: l.text },
  };
}

async function hubDeliveryDoctor(): Promise<
  ReturnType<typeof hubDeliveryLines>
> {
  const { readHubConfig } = await import("../hub-link/hub.js");
  let minutes = 15;
  try {
    minutes = readHubConfig()?.deliveryAlertMinutes ?? 15;
  } catch {
    /* empty */
  }
  const { journalSummary } =
    await import("../hub-link/hub-delivery-journal.js");
  return hubDeliveryLines(
    readDeliveryHealth(
      path.join(getStateDir(), "hub", "deliveries-health.json"),
    ),
    Date.now(),
    minutes,
    journalSummary(
      path.join(getStateDir(), "hub", "deliveries.jsonl"),
      Date.now(),
    ),
  );
}

export function hubAgentTokenLines(
  problems: readonly import("../hub-link/hub-agent-tokens.js").AgentTokenProblem[],
): { lines: string[]; checks: OnboardCheck[] } {
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const p of problems) {
    const when = Number.isFinite(Date.parse(p.at))
      ? new Date(p.at).toLocaleString()
      : p.at;
    const reconnect =
      p.code === "agents_not_covered" || p.code === "agents_manage_missing";
    const fix = reconnect
      ? "Settings › Hub: Reconnect"
      : p.what === "mint"
        ? "Den asks Hub again after hub.agent_token_retry_seconds; the agent uses the install's token meanwhile"
        : undefined;
    const detail = `agent ${p.agentId}: ${p.detail} (${when})`;
    lines.push(`  hub agent  ✗  ${detail}${fix ? `. ${fix}` : ""}`);
    checks.push({
      id: `hub:agent-token:${p.agentId}`,
      status: "fail",
      detail,
      ...(reconnect ? { ask: "Reconnect to Hub in Settings › Hub" } : {}),
    });
  }
  return { lines, checks };
}

async function hubAddressRows(
  st: import("../hub-link/hub.js").HubStatus,
): Promise<{ lines: string[]; checks: OnboardCheck[] }> {
  if (!st.configured || !st.connected) return { lines: [], checks: [] };
  const [{ readDenUrlTell, denUrlTellRow }, { readWebUrl }] = await Promise.all(
    [
      import("../hub-link/hub-den-url.js"),
      import("../edge/web-url.js"),
    ],
  );
  const row = denUrlTellRow(
    readDenUrlTell(getStateDir()),
    readWebUrl()?.url,
    st.url,
  );
  if (!row) return { lines: [], checks: [] };
  return {
    lines: [`  hub address  ⚠  ${row.detail}`],
    checks: [{ id: "hub:den-url", status: "warn", detail: row.detail }],
  };
}

export function hubProjectLines(
  connected: boolean,
  projects: {
    ws: string;
    link: { slug: string; name: string } | null;
    lost?: { slug: string; at: string };
    elsewhere?: {
      slug: string;
      name: string;
      origin: string;
      company?: string;
    };
    empty?: boolean;
  }[],
  cli: string,
): { lines: string[]; checks: OnboardCheck[] } {
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const { ws, link, elsewhere: e } of projects) {
    if (link || !e) continue;
    const where = `${e.origin.replace(/^https?:\/\//, "")}${e.company ? ` (company ${e.company})` : ""}`;
    const detail = `${ws}: linked to Hub project ${e.name} on ${where}, not the connected Hub, so Den sends Hub no project for it. Link it again: Settings › Hub, Connect's project review`;
    lines.push(`  hub project  ✗  ${detail}`);
    checks.push({ id: `hub:project:${ws}`, status: "fail", detail });
  }
  projects = projects.filter((p) => p.link || !p.elsewhere);
  for (const { ws, link, lost } of projects) {
    if (link || !lost) continue;
    const detail = `${ws}: was linked to Hub project ${lost.slug} (seen ${lost.at}) and has no link now, with no unlink asked. The audit (audit.jsonl, verb hub-link and config-write) says which writer dropped it`;
    const fix = `${cli} hub link -p ${ws} ${lost.slug}`;
    lines.push(`  hub project  ⚠  ${detail}. Link it again: \`${fix}\``);
    checks.push({ id: `hub:project:${ws}`, status: "warn", detail, fix });
  }
  if (!connected || !projects.length) return { lines, checks };
  projects = projects.filter((p) => p.link || !p.lost);
  for (const { ws, link, empty } of projects) {
    if (!link && empty) {
      const detail = `${ws}: empty, nothing to link`;
      lines.push(`  hub project  ✓  ${detail}`);
      checks.push({ id: `hub:project:${ws}`, status: "ok", detail });
      continue;
    }
    const name = link
      ? link.name === link.slug
        ? link.slug
        : `${link.name} (${link.slug})`
      : "";
    const detail = link
      ? `${ws}: linked to Hub project ${name}`
      : `${ws}: not linked to a Hub project, so Hub files its agents' work in Unfiled`;
    const fix = link ? undefined : `${cli} hub link -p ${ws}`;
    lines.push(
      `  hub project  ${link ? "✓" : "⚠"}  ${detail}${fix ? `. See Hub's suggestions: \`${fix}\`` : ""}`,
    );
    checks.push({
      id: `hub:project:${ws}`,
      status: link ? "ok" : "warn",
      detail,
      ...(fix ? { fix } : {}),
    });
  }
  const unlinked = projects.filter((p) => !p.link && !p.empty).length;
  if (unlinked > 1)
    lines.push(
      `  hub project  ⚠  ${unlinked} projects aren't linked. See what Hub suggests for each, and link them in one go: \`${cli} hub link --suggested\``,
    );
  return { lines, checks };
}

export function projectMcpLines(
  projects: { ws: string; raw: unknown }[],
  refSet: (name: string) => boolean,
  taken: readonly string[] = [],
): { lines: string[]; checks: OnboardCheck[] } {
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const { ws, raw } of projects) {
    const { servers, problems } = parseProjectMcpServers(raw, taken);
    for (const sv of servers) {
      const unset = sv.bearer && !refSet(sv.bearer);
      const detail = unset
        ? `${ws}: ${sv.name} ${sv.url}: secrets.refs.${sv.bearer} is not set, so its calls carry no bearer`
        : `${ws}: ${sv.name} ${sv.url}`;
      lines.push(`  mcp server  ${unset ? "⚠" : "✓"}  ${detail}`);
      checks.push({
        id: `mcp:server:${ws}:${sv.name}`,
        status: unset ? "warn" : "ok",
        detail,
        code: unset ? "bearer_unset" : "ok",
      });
    }
    problems.forEach((pr, i) => {
      const detail = `${ws}: ${pr}`;
      lines.push(`  mcp server  ⚠  ${detail}`);
      checks.push({
        id: `mcp:server:${ws}:bad:${i}`,
        status: "warn",
        detail,
        code: "bad_entry",
      });
    });
  }
  return { lines, checks };
}

async function projectsMcpRaw(): Promise<{ ws: string; raw: unknown }[]> {
  const { readWorkspacesFile } =
    await import("../projects/environment-manager/workspaces.js");
  try {
    return Object.entries(readWorkspacesFile().workspaces ?? {})
      .map(([ws, c]) => ({ ws, raw: c?.agents?.mcp_servers }))
      .filter((p) => p.raw !== undefined && p.raw !== null);
  } catch {
    return [];
  }
}

async function projectMcpDoctor(): Promise<{
  lines: string[];
  checks: OnboardCheck[];
}> {
  const { namedSecretRef } = await import("../secrets/stores/index.js");
  const { HUB_SERVER } = await import("../hub-link/hub.js");
  return projectMcpLines(
    await projectsMcpRaw(),
    (n) => namedSecretRef(n) !== null,
    [product().cli, HUB_SERVER],
  );
}

export function hubGithubLines(
  cov:
    | { orgs: import("../hub-link/hub-project-sync.js").OrgCoverage[] }
    | { error: string }
    | null,
): { lines: string[]; checks: OnboardCheck[] } {
  if (!cov) return { lines: [], checks: [] };
  if ("error" in cov)
    return {
      lines: [
        `  hub github   ⚠  Den couldn't ask Hub about GitHub access: ${cov.error}`,
      ],
      checks: [
        {
          id: "hub:github",
          status: "warn",
          detail: `Den couldn't ask Hub about GitHub access: ${cov.error}`,
        },
      ],
    };
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const o of cov.orgs) {
    if (o.access === "error") {
      const detail = o.error
        ? `Den Hub couldn't check ${o.org} on GitHub: ${o.error}. Try again later.`
        : `Den Hub couldn't check ${o.org} on GitHub. Try again later.`;
      lines.push(`  hub github   ⚠  ${detail}`);
      checks.push({ id: `hub:github:${o.org}`, status: "warn", detail });
      continue;
    }
    const what =
      o.access === "all"
        ? "all repos"
        : o.access === "some"
          ? `${o.covered} of ${o.total} repos`
          : "no repos (no access)";
    const give = o.access === "none" && !!o.installUrl;
    const url =
      o.access === "all"
        ? undefined
        : o.access === "some"
          ? (o.manageUrl ?? o.installUrl)
          : (o.installUrl ?? o.manageUrl);
    const detail = `${o.org}: Den Hub can read ${what}`;
    const ok = o.access === "all";
    lines.push(
      `  hub github   ${ok ? "✓" : "⚠"}  ${detail}${url ? `. ${give ? "Give Den Hub access" : "Change repos"}: ${url}` : ""}`,
    );
    checks.push({
      id: `hub:github:${o.org}`,
      status: ok ? "ok" : "warn",
      detail,
      ...(url ? { fix: url } : {}),
    });
  }
  return { lines, checks };
}

async function projectsWithHubProject(): Promise<
  {
    ws: string;
    link: { slug: string; name: string } | null;
    lost?: { slug: string; at: string };
    elsewhere?: {
      slug: string;
      name: string;
      origin: string;
      company?: string;
    };
    empty: boolean;
  }[]
> {
  const { readWorkspacesFile } =
    await import("../projects/environment-manager/workspaces.js");
  const { emptyProjectTest } = await import("../projects/empty-project.js");
  const { listRecords } = await import("../shared/agents/records.js");
  const { hubProjectOf, hubLinkElsewhere } =
    await import("../hub-link/hub-project-link.js");
  const { lostHubLinks } = await import("../hub-link/hub-links-seen.js");
  try {
    const file = readWorkspacesFile();
    const all = file.workspaces;
    const lost = new Map(lostHubLinks(all).map((l) => [l.ws, l.was]));
    const isEmpty = emptyProjectTest(
      () => file,
      () => listRecords(getStateDir()),
    );
    return Object.keys(all).map((ws) => {
      const was = lost.get(ws);
      const e = hubLinkElsewhere(ws, () => file);
      return {
        ws,
        link: hubProjectOf(ws, () => file),
        empty: isEmpty(ws),
        ...(was ? { lost: { slug: was.slug, at: was.at } } : {}),
        ...(e?.hub
          ? {
              elsewhere: {
                slug: e.slug,
                name: e.name,
                origin: e.hub.origin,
                ...(e.hub.company ? { company: e.hub.company } : {}),
              },
            }
          : {}),
      };
    });
  } catch {
    return [];
  }
}

export interface DoctorAddress {
  state: import("../edge/address-check.js").AddressState;
  edge: boolean;
}

export function addressLines(
  w: import("../edge/web-url.js").WebUrl | null,
  title: string,
  cli: string,
  checked: DoctorAddress | null = null,
  alias: string | null = null,
  others: readonly string[] = [],
): { lines: string[]; problem: boolean; check: OnboardCheck } {
  const loop = w ? loopbackRefusal(w.url) : null;
  if (w && loop) {
    let lead = "";
    let url: string | undefined;
    if (checked && checked.state.wanted === w.url) {
      const said = statedAddress(checked.state, checked.edge);
      if (said.unchecked) {
        const why = edgeUncheckedLine(said.unchecked, {
          lang: cliLanguage(),
          title,
          cli,
        });
        lead = said.address ? `${said.address}. ${why} ` : `${why} `;
        url = said.address ?? undefined;
      }
    }
    const detail =
      lead +
      (alias
        ? `${loop}. Make ${alias} the address: Settings › Den's address (${ADDRESS_SETTINGS_LINK}), or run \`${cli} web url ${alias}\``
        : `${loop}. Set the address other devices open: Settings › Den's address (${ADDRESS_SETTINGS_LINK}), or run \`${cli} web url <address>\``);
    return {
      lines: ["", `${title} doctor: Address`, "", `  address  ✗  ${detail}`],
      problem: true,
      check: {
        id: "address",
        status: "fail",
        detail,
        code: alias ? "loopback_alias" : "loopback",
        ...(url ? { url } : {}),
        settings: ADDRESS_SETTINGS_LINK,
        ...(alias
          ? { fix: `${cli} web url ${alias}` }
          : {
              ask: `${w.url} only opens on this machine. What address do people open this ${title} at (for example https://${cli}.local.example.com)? Then run \`${cli} web url <address>\`.`,
            }),
      },
    };
  }
  if (!w) {
    const detail = `not set: set it in Settings › Den's address (${ADDRESS_SETTINGS_LINK}), or run \`${cli} web url <address>\` (for example https://${cli}.local.example.com)`;
    return {
      lines: ["", `${title} doctor: Address`, "", `  address  ✗  ${detail}`],
      problem: true,
      check: {
        id: "address",
        status: "fail",
        detail,
        code: "not_set",
        settings: ADDRESS_SETTINGS_LINK,
        ask: `What address do people open this ${title} at (for example https://${cli}.local.example.com)? Then run \`${cli} web url <address>\`.`,
      },
    };
  }
  if (checked && checked.state.wanted === w.url) {
    const said = statedAddress(checked.state, checked.edge);
    if (said.unchecked) {
      const words = { lang: cliLanguage(), title, cli };
      const why = edgeUncheckedLine(said.unchecked, words);
      const detail = said.address ? `${said.address}. ${why}` : why;
      return {
        lines: ["", `${title} doctor: Address`, "", `  address  ⚠  ${detail}`],
        problem: false,
        check: {
          id: "address",
          status: "warn",
          detail,
          code: "edge_unchecked",
          ...(said.address ? { url: said.address } : {}),
        },
      };
    }
  }
  const rest = others.filter((u) => u !== w.url);
  const detail = w.confirmed
    ? w.url
    : `${w.url}, taken from ${w.from ?? "what this install had"}: confirm it with \`${cli} web url ${w.url}\`` +
      (rest.length ? `. Other edge addresses: ${rest.join(", ")}` : "");
  return {
    lines: [
      "",
      `${title} doctor: Address`,
      "",
      `  address  ${w.confirmed ? "✓" : "⚠"}  ${detail}`,
    ],
    problem: false,
    check: {
      id: "address",
      status: w.confirmed ? "ok" : "warn",
      detail,
      code: w.confirmed ? "confirmed" : "unconfirmed",
    },
  };
}

export async function addressCheckLines(
  title: string,
  cli: string,
  deps: Partial<import("../edge/address-check.js").CheckDeps> = {},
  checked?: DoctorAddress | null,
): Promise<{
  lines: string[];
  check: OnboardCheck | null;
  works: boolean;
}> {
  const { doctorAddressLines, cliLanguage } =
    await import("../edge/address-check.js");
  const w = readWebUrl();
  const st = (checked ?? (await doctorAddress(cli, deps)))?.state;
  if (!w || !st) return { lines: [], check: null, works: false };
  const d = doctorAddressLines(st, { lang: cliLanguage(), title, cli });
  const [head, ...rest] = d.lines;
  return {
    lines: [
      `  ${d.status === "ok" ? "✓" : "!"} ${head}`,
      ...rest.map((l) => `      ${l}`),
    ],
    check: {
      id: "address_reaches",
      status: d.status,
      detail: d.lines.join(" "),
      code: d.code,
      ...(st.address ? { url: st.address } : {}),
    },
    works: w.url.startsWith("https:") && st.wantedAnswer === "den",
  };
}

function addressLastAnswered(): string | null {
  try {
    const j = JSON.parse(
      fs.readFileSync(path.join(getStateDir(), "address-proof.json"), "utf8"),
    ) as { lastAnswered?: unknown };
    return typeof j.lastAnswered === "string" ? j.lastAnswered : null;
  } catch {
    return null;
  }
}

export function fixtureMadeByLine(
  hasKey: boolean,
  how: import("../test-installs/fixture-setup-secret.js").FixtureMadeBy | null,
): string | null {
  if (!hasKey) return null;
  const words =
    how === "setup-secret"
      ? "made from the setup secret"
      : how === "settings"
        ? "made by Settings › Access › Set up test person"
        : how === "creation"
          ? "made at creation (a new test install)"
          : "set up (how isn't recorded)";
  return `  test person  ✓  ${words}`;
}

function fixtureLineNow(): string | null {
  try {
    return fixtureMadeByLine(
      fs.existsSync(fixturePersonPath(getStateDir())),
      readFixtureMadeBy(getStateDir()),
    );
  } catch {
    return null;
  }
}

export function sessionHostLines(
  w: import("../edge/web-url.js").WebUrl | null,
  works: boolean,
  title: string,
  cli: string,
  lastAnswered: string | null = null,
): { lines: string[]; check: OnboardCheck } {
  if (!w) {
    const detail = `no address yet: the Address row says what to set. Until one is set, the sign-in lives on localhost here`;
    return {
      lines: ["", `${title} doctor: Sign-in`, "", `  sign-in  ℹ  ${detail}`],
      check: { id: "signin_host", status: "ok", detail, code: "no_address" },
    };
  }
  const named = w.url.startsWith("https:") && works ? w.url : null;
  const since =
    !named && w.url.startsWith("https:") && lastAnswered
      ? `${w.url} last answered as this ${title} at ${new Date(lastAnswered).toLocaleString()}; `
      : "";
  const detail = named
    ? `the sign-in lives only on ${named}`
    : `${since}the sign-in lives on the address the browser uses (localhost here), so other apps you open on it could see the sign-in. Set up the https address: Settings › Den's address (${ADDRESS_SETTINGS_LINK}), or run \`${cli} web url https://<address>\` and \`${cli} edge up\``;
  return {
    lines: [
      "",
      `${title} doctor: Sign-in`,
      "",
      `  sign-in  ${named ? "✓" : w.url.startsWith("https:") ? "!" : "⚠"}  ${detail}`,
    ],
    check: {
      id: "signin_host",
      status: named ? "ok" : "warn",
      detail,
      code: named
        ? "https_proven"
        : w.url.startsWith("https:")
          ? "https_not_answering"
          : "not_https",
      ...(named ? {} : { settings: ADDRESS_SETTINGS_LINK }),
    },
  };
}

export async function edgeAddresses(): Promise<string[]> {
  try {
    const { readWebPort } = await import("../edge/config.js");
    const { webRouteFindings } = await import("../edge/render.js");
    if (!hasEdgeBlock()) return [];
    const hits = webRouteFindings(
      readEdgeConfig(),
      new Set([readWebPort()]),
    ).map((r) => ({ url: r.url, from: "", named: r.named }));
    return rankFindings(hits).map((r) => r.url);
  } catch {
    return [];
  }
}

export async function doctorAddress(
  cli: string,
  deps: Partial<import("../edge/address-check.js").CheckDeps> = {},
): Promise<DoctorAddress | null> {
  const { checkAddress, localIdentityKey } =
    await import("../edge/address-check.js");
  const { readWebPort } = await import("../edge/config.js");
  const w = readWebUrl();
  if (!w) return null;
  let port: number;
  try {
    port = readWebPort();
  } catch {
    return null;
  }
  const state = await checkAddress({
    webPort: port,
    wanted: w.url,
    key: localIdentityKey(getStateDir()),
    cli,
    ...deps,
  });
  let domains: string[] = [];
  try {
    domains = hasEdgeBlock() ? edgeDomains(readEdgeConfig()) : [];
  } catch {
    domains = [];
  }
  return { state, edge: isEdgeAddress(w.url, domains) };
}

async function pushSubscriptionCount(): Promise<number | undefined> {
  try {
    const { pushSubscriptionCount: count } =
      await import("../notifications/push-subscription-count.js");
    return count(getStateDir());
  } catch {
    return undefined;
  }
}

export function pushContactLines(
  w: import("../edge/web-url.js").WebUrl | null,
  title: string,
  cli: string,
  subscriptions?: number,
): { lines: string[]; check: OnboardCheck } {
  const c = pushContact(w?.url);
  const facts = {
    contact: c.accepted ? ("https" as const) : ("mailto" as const),
    subject: c.subject,
  };
  if (!c.accepted && subscriptions === 0) {
    const detail = `no phone has push alerts on yet. When one does, it needs an https address: Settings › Den's address (${ADDRESS_SETTINGS_LINK})`;
    return {
      lines: ["", `${title} doctor: Push alerts`, "", `  push  ℹ  ${detail}`],
      check: {
        id: "push_contact",
        status: "ok",
        detail,
        code: "no_subscriptions",
        ...facts,
      },
    };
  }
  const detail = c.accepted
    ? `push services are given ${c.subject} as the contact`
    : `push alerts may not reach phones: with no https address, push services are given ${c.subject} as the contact, and some refuse it. Set one in Settings › Den's address (${ADDRESS_SETTINGS_LINK}), or run \`${cli} web url https://<address>\``;
  return {
    lines: [
      "",
      `${title} doctor: Push alerts`,
      "",
      `  push  ${c.accepted ? "✓" : "⚠"}  ${detail}`,
    ],
    check: {
      id: "push_contact",
      status: c.accepted ? "ok" : "warn",
      detail,
      code: c.accepted ? "https_contact" : "mailto_fallback",
      ...facts,
      ...(c.accepted ? {} : { settings: ADDRESS_SETTINGS_LINK }),
    },
  };
}

export function edgeRotationLines(
  title: string,
  o: {
    edgeDir?: () => string | null;
    projects?: () => string[];
  } = {},
): { lines: string[]; checks: OnboardCheck[] } {
  const dir = (
    o.edgeDir ??
    (() => {
      try {
        return readEdgeConfig().stateDir;
      } catch {
        return null;
      }
    })
  )();
  if (!dir || !fs.existsSync(dir)) return { lines: [], checks: [] };
  const at = edgeProofRotation({ stateDir: dir }).rotatedAt;
  const none = !at && readEdgeProof(dir) === null;
  const rotate = none
    ? "the edge has no proof yet, nothing to rotate"
    : at
      ? `the edge's proof was rotated once, at ${at}, after agents lost read access to the edge's state folder`
      : `the edge's proof hasn't been rotated since agents lost read access to the edge's state folder: ${title} rotates it once at its next start (people stay signed in)`;
  const checks: OnboardCheck[] = [
    { id: "edge_rotate", status: at || none ? "ok" : "warn", detail: rotate },
  ];
  const since = at ? Date.parse(at) : Infinity;
  const projects = (
    o.projects ??
    (() => {
      try {
        return getActiveWorkspaces();
      } catch {
        return [];
      }
    })
  )();
  const stale = stacksWithGeneratedSecrets({ stateDir: dir }).filter((f) => {
    try {
      const m = fs.statSync(path.join(dir, "stacks", f, "generated.env"));
      return !(m.mtimeMs > since);
    } catch {
      return false;
    }
  });
  const named = stale.map((f) => {
    const p = projects
      .filter((w) => f.endsWith(`-${w}`))
      .sort((a, b) => b.length - a.length)[0];
    return p
      ? { stack: f.slice(0, -p.length - 1), project: p }
      : { stack: f, project: null };
  });
  const stacks = named.length
    ? `agents could read these stacks' generated secrets before: ${named
        .map((n) =>
          n.project
            ? `${n.stack} (project ${n.project}): ${n.project}'s agent rotates them the stack's own way`
            : `${n.stack}: its project's agent rotates them the stack's own way`,
        )
        .join(
          "; ",
        )}. ${title} never makes new values, which would lock a stack out of its data`
    : "no stack's generated secrets wait on a rotation";
  checks.push({
    id: "edge_stack_secrets",
    status: named.length ? "warn" : "ok",
    detail: stacks,
  });
  return {
    lines: [
      "",
      `${title} doctor: Edge secrets`,
      "",
      `  edge rotate  ${at || none ? "✓" : "⚠"}  ${rotate}`,
      `  stack secrets  ${named.length ? "⚠" : "✓"}  ${stacks}`,
    ],
    checks,
  };
}

export function sharedUserLines(
  title: string,
  o: {
    stateDir?: string;
    registry?: string;
    home?: string;
    maxEntries?: number;
    maxDepth?: number;
    serverRunning?: () => boolean;
    trailReadable?: boolean;
    installMode?: "personal" | "strict";
    unsandboxed?: () => { id: string; projects: string[] }[];
    reposOf?: (project: string) => string[];
    distRoot?: string;
  } = {},
): { lines: string[]; checks: OnboardCheck[] } {
  const stateDir = o.stateDir ?? getStateDir();
  let folderShared = false;
  try {
    folderShared = stateDirShared(stateDir, o.distRoot ?? getDistRoot());
  } catch {
    folderShared = false;
  }
  let folderIgnored: string | null = null;
  try {
    folderIgnored = ownStateDirProblem(o.distRoot ?? getDistRoot());
  } catch {
    folderIgnored = null;
  }
  if (folderIgnored) folderShared = true;
  const folderDetail =
    folderIgnored ??
    (folderShared
      ? `another copy of ${title} on this computer uses this state folder too; Settings › Hub's Connect offers to give this one its own`
      : "this install's state folder is its own");
  const reg = o.registry ?? registryDir();
  const home = o.home ?? process.env.HOME;
  const others = listOtherInstalls(reg, {
    ownStateDir: stateDir,
    ...(home ? { home } : {}),
  }).length;
  const shared = others
    ? `${others} other install${others === 1 ? " runs" : "s run"} as this login on this computer. Their agents are kept out of ${title}'s credentials by deny rules, which bind an agent that follows them; a separate login for each install keeps them apart for certain`
    : "no other install runs as this login on this computer";
  const registered = isRegistered(reg, stateDir);
  const running = (o.serverRunning ?? (() => serverRecorded(stateDir)))();
  const regOk = registered || !running;
  const regDetail = registered
    ? "this install is in the install registry, so other installs' agents on this login are denied its files"
    : running
      ? `this install isn't in the install registry, though ${title} is running, so other installs' agents on this login aren't denied its files. Restart ${title} to add it`
      : `this install isn't in the install registry yet: ${title} adds it at its next start`;
  const installMode =
    o.installMode ??
    (() => {
      try {
        return readAgentsConfig().mode;
      } catch {
        return "strict" as const;
      }
    })();
  const trailSetAside = agentsMayReadTrail({ mode: installMode }, stateDir);
  const trailReadable = o.trailReadable ?? trailSetAside;
  const trailOk = trailSetAside || !running;
  const trailDetail = trailSetAside
    ? "agents can read the activity trail"
    : running
      ? `agents can't read the activity trail, because the older trail isn't set aside yet. Restart ${title}; if it fails again, ${title}'s log says why`
      : `agents read the activity trail once ${title} sets the older trail aside, at its next start`;
  const trailShown = installMode === "personal";
  const rules = bothSpellings(stateDir).flatMap((d) =>
    stateDirDenyRules(d, home, { trailReadable }),
  );
  const maxEntries = o.maxEntries ?? 20000;
  const maxDepth = o.maxDepth ?? 8;
  const walked = uncoveredSecretFiles(
    stateDir,
    rules,
    maxEntries,
    maxDepth,
    trailReadable,
  );
  const loose = walked.files.map(safeShownPath);
  const partial = walked.capped
    ? `checked the first ${maxEntries} entries only`
    : walked.deep
      ? `checked ${maxDepth} folders deep only`
      : "";
  const outside = (o.unsandboxed ?? (() => unsandboxedAgents(stateDir)))();
  const looseWarn = (loose.length > 0 || !!partial) && outside.length > 0;
  const SHOWN = 10;
  const listed =
    loose.length && !outside.length
      ? `${loose.length} 0600 file${loose.length === 1 ? "" : "s"} in the state folder ha${loose.length === 1 ? "s" : "ve"} no Claude Read rule; the OS sandbox keeps every agent out of the state folder`
      : loose.length
        ? `agents' deny rules don't cover these 0600 files in the state folder: ${loose
            .slice(0, SHOWN)
            .join(
              ", ",
            )}${loose.length > SHOWN ? `, and ${loose.length - SHOWN} more` : ""}`
        : partial
          ? "agents' deny rules cover every 0600 file the walk reached in the state folder"
          : "agents' deny rules cover every 0600 file in the state folder";
  const reposOf = o.reposOf ?? projectRepoDirsOf;
  const readable = stateCredentialsPresent(stateDir);
  const more = walked.files.filter(
    (f) => f.split(path.sep)[0] !== SESSION_SIGNING_DIR,
  ).length;
  const agentRows = outside.map((a) => {
    const repoFiles = [
      ...new Set(
        a.projects.flatMap((p) => reposOf(p).map((d) => path.resolve(d))),
      ),
    ].filter((d) => {
      try {
        return fs.lstatSync(path.join(d, REPO_SECRETS_FILE)).isFile();
      } catch {
        return false;
      }
    }).length;
    const what = [
      ...readable,
      ...(repoFiles
        ? [
            `${repoFiles} project stack secrets file${repoFiles === 1 ? "" : "s"}`,
          ]
        : []),
      ...(more ? [`and ${more} more 0600 file${more === 1 ? "" : "s"}`] : []),
    ];
    const detail = `${safeShownPath(a.id)} runs outside the OS sandbox (by its last start's record), so its shell can read ${what.length ? what.join(", ") : "the state folder"}. A person turns its sandbox on with agents.sandbox in user.yml`;
    return { id: `agent_unsandboxed:${a.id}`, detail };
  });
  const looseDetail = partial ? `${listed} (${partial})` : listed;
  const mark = (ok: boolean) => (ok ? "✓" : "⚠");
  return {
    lines: [
      "",
      `${title} doctor: Installs on this login`,
      "",
      `  same login  ${mark(!others)}  ${shared}`,
      `  registry  ${mark(regOk)}  ${regDetail}`,
      `  0600 files  ${mark(!looseWarn)}  ${looseDetail}`,
      `  state folder  ${mark(!folderShared)}  ${folderDetail}`,
      ...(trailShown
        ? [`  activity trail  ${mark(trailOk)}  ${trailDetail}`]
        : []),
      ...agentRows.map((r) => `  sandbox off  ⚠  ${r.detail}`),
    ],
    checks: [
      { id: "shared_user", status: others ? "warn" : "ok", detail: shared },
      {
        id: "install_registry",
        status: regOk ? "ok" : "warn",
        detail: regDetail,
      },
      {
        id: "uncovered_files",
        status: looseWarn ? "warn" : "ok",
        detail: looseDetail,
      },
      {
        id: "state_folder",
        status: folderShared ? "warn" : "ok",
        detail: folderDetail,
      },
      ...(trailShown
        ? [
            {
              id: "trail_set_aside",
              status: trailOk ? ("ok" as const) : ("warn" as const),
              detail: trailDetail,
            },
          ]
        : []),
      ...agentRows.map((r) => ({
        id: r.id,
        status: "warn" as const,
        detail: r.detail,
      })),
    ],
  };
}

function unsandboxedAgents(
  stateDir: string,
): { id: string; projects: string[] }[] {
  try {
    return listRecords(stateDir)
      .filter((r) => r.sandbox?.applied !== true)
      .map((r) => ({ id: r.id, projects: [r.workspace, ...(r.grants ?? [])] }));
  } catch {
    return [];
  }
}

function hubTokenFiles(stateDir: string): boolean {
  try {
    return fs
      .readdirSync(path.join(stateDir, "hub"))
      .some((n) => n === "token" || /^token-[0-9a-f]{10}$/.test(n));
  } catch {
    return false;
  }
}

function stateCredentialsPresent(stateDir: string): string[] {
  const has = (rel: string) => fs.existsSync(path.join(stateDir, rel));
  return [
    ...(has("web.secret") ? ["web.secret"] : []),
    ...(has("web-sessions.json") ? ["the browser sign-ins"] : []),
    ...(has("actor-token") ? ["the agents' tokens"] : []),
    ...(hubTokenFiles(stateDir) ? ["the Hub token"] : []),
    ...(has("push-vapid.json") ? ["the push key"] : []),
    ...(has("fixture-person.key") ? ["the test person's key"] : []),
    ...(has(SESSION_SIGNING_DIR) ? ["the agents' signing key"] : []),
  ];
}

export function repoSecretLines(
  o: {
    repoDirs?: string[];
    distRoot?: string;
    home?: string;
    rules?: (repoDirs: string[], authDirs: string[]) => string[];
    unsandboxed?: () => { id: string; projects: string[] }[];
    reposOf?: (project: string) => string[];
  } = {},
): { lines: string[]; checks: OnboardCheck[] } {
  const repoDirs = o.repoDirs ?? projectRepoDirs();
  const authDir = path.join(o.distRoot ?? getDistRoot(), PLAYWRIGHT_AUTH_DIR);
  const home = o.home ?? process.env.HOME;
  const isFile = (f: string) => {
    try {
      return fs.lstatSync(f).isFile();
    } catch {
      return false;
    }
  };
  const secrets = [...new Set(repoDirs.map((d) => path.resolve(d)))]
    .map((d) => path.join(d, REPO_SECRETS_FILE))
    .filter(isFile);
  const signIns = (() => {
    try {
      return fs
        .readdirSync(authDir)
        .map((n) => path.join(authDir, n))
        .filter(isFile);
    } catch {
      return [];
    }
  })();
  const rules = (
    o.rules ??
    ((r, a) =>
      repoSecretDenyRules(
        r.flatMap(bothSpellings),
        a.flatMap(bothSpellings),
        home,
      ))
  )(repoDirs, [authDir]);
  const shown = (f: string) =>
    safeShownPath(path.join(path.basename(path.dirname(f)), path.basename(f)));
  const loose = [...secrets, ...signIns].filter(
    (f) => !readRulesCover(rules, f),
  );
  const signInsShown = (n: number) =>
    n ? [`${n} cached sign-in${n === 1 ? "" : "s"}`] : [];
  const parts = [
    ...(secrets.length ? [secrets.map(shown).join(", ")] : []),
    ...signInsShown(signIns.length),
  ];
  const reposOf = o.reposOf ?? projectRepoDirsOf;
  const exposed = (
    o.unsandboxed ??
    (() =>
      listRecords(getStateDir())
        .filter((r) => r.sandbox?.applied !== true)
        .map((r) => ({
          id: r.id,
          projects: [r.workspace, ...(r.grants ?? [])],
        })))
  )()
    .map((a) => {
      const reach = new Set(
        a.projects.flatMap((p) => reposOf(p).map((d) => path.resolve(d))),
      );
      const mine = secrets.filter((f) => reach.has(path.dirname(f)));
      const what = [...mine.map(shown), ...signInsShown(signIns.length)];
      return what.length ? `${a.id}: ${what.join(", ")}` : "";
    })
    .filter(Boolean);
  const detail = !parts.length
    ? "no stack secrets file in a project repo and no cached sign-ins"
    : loose.length
      ? `not covered by agents' rules: ${loose.map(shown).join(", ")}`
      : exposed.length
        ? `readable by agents whose sandbox is off (agents.sandbox): ${exposed.join("; ")}`
        : `the OS sandbox keeps agents out of ${parts.join(" and ")}; agents' rules deny them too`;
  const warn = loose.length > 0 || exposed.length > 0;
  return {
    lines: [`  repo secrets  ${warn ? "⚠" : "✓"}  ${detail}`],
    checks: [{ id: "repo_secret_files", status: warn ? "warn" : "ok", detail }],
  };
}

const NOT_CREDENTIAL_FILE = (name: string) =>
  name === AUDIT_FILE || name.startsWith(`${AUDIT_FILE}.`);

const NOT_CREDENTIAL_DIRS: readonly string[] = [
  DEN_PROCS_DIR,
  "audit",
  AUDIT_PERSON_QUEUE_DIR,
  AUDIT_INTAKE_DIR,
];

function serverRecorded(stateDir: string): boolean {
  try {
    return fs
      .readdirSync(path.join(stateDir, DEN_PROCS_DIR))
      .map((n) => /^server-(\d+)\.json$/.exec(n))
      .some((m) => !!m && pidAlive(Number(m[1])));
  } catch {
    return false;
  }
}

function uncoveredSecretFiles(
  stateDir: string,
  rules: string[],
  maxEntries: number,
  maxDepth: number,
  trailReadable: boolean,
): { files: string[]; capped: boolean; deep: boolean } {
  const out: string[] = [];
  let seen = 0;
  let capped = false;
  let deep = false;
  const walk = (dir: string, depth: number): void => {
    let names: fs.Dirent[] = [];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of names) {
      if (++seen > maxEntries) {
        capped = true;
        return;
      }
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth === 0 && NOT_CREDENTIAL_DIRS.includes(e.name)) continue;
        if (depth >= maxDepth) deep = true;
        else walk(p, depth + 1);
      } else if (e.isFile()) {
        if (trailReadable && depth === 0 && NOT_CREDENTIAL_FILE(e.name))
          continue;
        try {
          if ((fs.lstatSync(p).mode & 0o777) !== 0o600) continue;
        } catch {
          continue;
        }
        if (!readRulesCover(rules, p)) out.push(path.relative(stateDir, p));
      }
      if (capped) return;
    }
  };
  walk(path.resolve(stateDir), 0);
  return { files: out.sort(), capped, deep };
}

function safeShownPath(rel: string): string {
  return rel
    .split(path.sep)
    .map((seg) => {
      const s = seg.replace(/[0-9A-Fa-f]{33,}/g, "<id>");
      return /^(?:[A-Za-z0-9._-]|<id>){1,64}$/.test(s) ? s : "<name>";
    })
    .join("/");
}

export function edgeProofLines(
  title: string,
  cli: string,
  edgeDir: () => string | null = () => {
    try {
      return readEdgeConfig().stateDir;
    } catch {
      return null;
    }
  },
): { lines: string[]; check?: OnboardCheck } {
  const dir = edgeDir();
  if (!dir) return { lines: [] };
  const yml = readEdgeDynamic(dir);
  if (yml === null) return { lines: [] };
  const proof = readEdgeProof(dir);
  const stale = !!proof && !proofIsCurrent(dir);
  const held = edgeTrustHeld(dir);
  const carried = !!proof && !stale && !held && yml.includes(proof);
  const detail = held
    ? `${title} holds back the edge's trust: ${held}. So everyone signs in through it, this machine too, until \`${cli} edge up\` recreates it as ${title} renders it`
    : carried
      ? `the edge carries ${title}'s proof on its route; requests through it are believed only with it. A new one: \`${cli} edge up --rotate-proof\``
      : stale
        ? `the edge's proof is from an older version and ${title} couldn't make a new one (can it write ${dir}?), so everyone signs in through it, this machine too. Run \`${cli} edge up --rotate-proof\``
        : `the edge doesn't carry ${title}'s proof yet, so everyone signs in through it, this machine too. ${title} adds it at its next start, or run \`${cli} edge up\``;
  const watch = readEdgeWatchState(dir);
  const watchDetail =
    watch?.state === "down"
      ? `${title} can't follow the edge container's Docker events, so an address the edge gave up could reach another container unnoticed. Until it can again, nothing read before the watch ended is believed, and ${title} reads the edge's address again every 5 s`
      : watch?.state === "up"
        ? `${title} follows the edge container's Docker events: an address the edge gives up stops counting as the edge at once`
        : null;
  const ok = carried && watch?.state !== "down";
  return {
    lines: [
      "",
      `${title} doctor: Edge proof`,
      "",
      `  edge proof  ${carried ? "✓" : "⚠"}  ${detail}`,
      ...(watchDetail
        ? [`  edge watch  ${watch?.state === "up" ? "✓" : "⚠"}  ${watchDetail}`]
        : []),
    ],
    check: {
      id: "edge_proof",
      status: ok ? "ok" : "warn",
      detail: watch?.state === "down" ? `${detail}. ${watchDetail}` : detail,
    },
  };
}

export function bridgeListenLines(
  title: string,
  state: () => ReturnType<typeof readBridgeState> = () =>
    readBridgeState(getStateDir()),
): { lines: string[]; check?: OnboardCheck } {
  const o = state();
  if (!o) return { lines: [] };
  const ok = o.state === "listening";
  const detail = bridgeLine(o, title);
  return {
    lines: [
      "",
      `${title} doctor: Docker bridge`,
      "",
      `  bridge  ${ok ? "✓" : "⚠"}  ${detail}`,
    ],
    check: { id: "bridge_listen", status: ok ? "ok" : "warn", detail },
  };
}

export function selfUpdateLines(
  title: string,
  d: {
    config: () => Pick<
      ReturnType<typeof readServerAgentConfig>,
      "selfUpdate" | "selfUpdateFrom" | "updateCheckMs"
    >;
    state: () => CheckState | null;
    orgFile: string;
    pin?: () => PinRecord | null;
  } = {
    config: () => readServerAgentConfig(),
    state: () => readCheckState(getStateDir()),
    orgFile: product().configFile,
  },
): { lines: string[]; check: OnboardCheck } {
  let r: { status: "ok" | "warn"; detail: string };
  try {
    r = selfUpdateSummary(d.config(), d.state(), d.orgFile);
  } catch (e) {
    r = {
      status: "warn",
      detail: `self_update: unknown, the config can't be read: ${(e as Error).message}`,
    };
  }
  let pin: string | null = null;
  try {
    pin = pinDoctorText((d.pin ?? (() => readPinRecord(getStateDir())))());
  } catch {
    pin = null;
  }
  return {
    lines: [
      "",
      `${title} doctor: New versions`,
      "",
      `  self_update  ${r.status === "ok" ? "✓" : "⚠"}  ${r.detail}`,
      ...(pin ? [`  pin          ·  ${pin}`] : []),
    ],
    check: { id: "self_update", status: r.status, detail: r.detail },
  };
}

export function attentionLostLines(
  title: string,
  stateDir: string = getStateDir(),
  read: () => { language?: unknown } = readUserConfig,
): ReturnType<typeof lostMarkLines> {
  let lang: unknown;
  try {
    lang = read().language;
  } catch {
    lang = undefined;
  }
  return lostMarkLines(lostFiles(stateDir), {
    lang,
    title,
  });
}

export function oldPinsLines(
  title: string,
  read: () => { shell?: unknown } = readUserConfig,
  projectsOf?: PinProjects,
): { lines: string[]; check: OnboardCheck | null } {
  let shell: unknown;
  try {
    shell = read().shell;
  } catch {
    return { lines: [], check: null };
  }
  let of = projectsOf;
  if (!of)
    try {
      of = pinProjectsOf(readWorkspacesFile().workspaces ?? {});
    } catch {
      of = undefined;
    }
  const { kept, skipped } = pinNotes(shell, of);
  if (!kept.length && !skipped.length) return { lines: [], check: null };
  const lines = ["", `${title} doctor: Pins`, ""];
  for (const k of kept)
    lines.push(`  kept, no project  ·  ${k} (shown under All)`);
  for (const k of skipped)
    lines.push(
      `  skipped          ⚠  ${k} (not a pin; left in user.yml, not shown)`,
    );
  const detail = [
    kept.length ? `${kept.length} kept with no project` : "",
    skipped.length ? `${skipped.length} skipped, not a pin` : "",
  ]
    .filter(Boolean)
    .join("; ");
  return {
    lines,
    check: {
      id: "pins",
      status: skipped.length ? "warn" : "ok",
      detail,
      code:
        kept.length && skipped.length
          ? "kept_and_skipped"
          : kept.length
            ? "kept"
            : "skipped",
      kept: [...kept],
      skipped: [...skipped],
    },
  };
}

export function requestKeepLines(
  title: string,
  read: () => Pick<UserConfig, "ui" | "requests"> = readUserConfig,
): { lines: string[]; check: OnboardCheck | null } {
  let u: Pick<UserConfig, "ui" | "requests">;
  try {
    u = read();
  } catch {
    return { lines: [], check: null };
  }
  const old = u.ui?.request_memory_seconds;
  if (old === undefined || old === null) return { lines: [], check: null };
  const mins = Math.round((Number(old) / 60) * 10) / 10;
  const detail =
    u.requests?.keep_minutes !== undefined
      ? "ui.request_memory_seconds no longer counts: requests.keep_minutes is set. Remove the old line."
      : `ui.request_memory_seconds is now requests.keep_minutes (${mins} minutes). The old line still counts until 0.4.49: move it.`;
  return {
    lines: [
      "",
      `${title} doctor: Request ledger`,
      "",
      `  keep time  ⚠  ${detail}`,
    ],
    check: { id: "request_keep", status: "warn", detail },
  };
}

export function signinRequestLines(
  title: string,
  o: { stateDir?: () => string; now?: number } = {},
): { lines: string[]; check?: OnboardCheck } {
  let text = "";
  try {
    text = fs.readFileSync(
      path.join((o.stateDir ?? getStateDir)(), AUDIT_FILE),
      "utf-8",
    );
  } catch {
    /* empty */
  }
  const entries: { ts: string; verb: string; detail: string }[] = [];
  for (const l of text.split("\n")) {
    if (!l.includes(SIGNIN_REQUEST_VERB)) continue;
    try {
      const e = JSON.parse(l) as {
        ts?: unknown;
        verb?: unknown;
        detail?: unknown;
      };
      if (typeof e.ts === "string" && typeof e.verb === "string")
        entries.push({
          ts: e.ts,
          verb: e.verb,
          detail: String(e.detail ?? ""),
        });
    } catch {
      /* empty */
    }
  }
  const c = signinRequestCounts(entries, o.now);
  const detail = c.requests
    ? `${c.requests} sign-in request${c.requests === 1 ? "" : "s"} in the last day, ${c.notApproved} nobody approved. The activity trail (verb signin-request) says where each came from`
    : "no sign-in requests in the last day";
  const status = c.notApproved ? "warn" : "ok";
  return {
    lines: [
      "",
      `${title} doctor: Sign-in requests`,
      "",
      `  sign-in requests  ${status === "ok" ? "✓" : "⚠"}  ${detail}`,
    ],
    check: { id: "signin_requests", status, detail },
  };
}

export function auditReportLines(
  title: string,
  o: { stateDir?: string; now?: Date } = {},
): { lines: string[]; check: OnboardCheck } {
  const since = (o.now ?? new Date()).getTime() - 24 * 3_600_000;
  let reports = 0;
  let drops = 0;
  for (const e of readAuditRows(o.stateDir ?? getStateDir())) {
    const at = Date.parse(String(e.ts ?? ""));
    if (!(at >= since)) continue;
    if (e.queued === true && e.unverified === true) reports++;
    else if (e.verb === QUEUE_DROPPED_VERB) drops++;
  }
  const said = reports
    ? `${reports} audit entr${reports === 1 ? "y" : "ies"} in the last day came in as reports: queued by a process, unverified, no one's word (the activity trail marks each)`
    : "no audit entry in the last day came in as a report";
  const detail = drops
    ? `${said}. The intake dropped queued entries ${drops} time${drops === 1 ? "" : "s"} (verb ${QUEUE_DROPPED_VERB} says why)`
    : said;
  const status = drops ? "warn" : "ok";
  return {
    lines: [
      "",
      `${title} doctor: Audit reports`,
      "",
      `  audit reports  ${status === "ok" ? "✓" : "⚠"}  ${detail}`,
    ],
    check: { id: "audit_reports", status, detail },
  };
}

export function instructionSizeLines(
  title: string,
  deps: {
    records?: () => AgentRecord[];
    settings?: () => ContextWatchSettings;
    env?: NodeJS.ProcessEnv;
  } = {},
): { lines: string[]; checks: OnboardCheck[] } {
  let records: AgentRecord[] = [];
  let s: ContextWatchSettings;
  try {
    records = (deps.records ?? (() => listRecords(getStateDir())))();
    s = (
      deps.settings ??
      (() => contextWatchSettings(readUserConfig().agent_context))
    )();
  } catch {
    return { lines: [], checks: [] };
  }
  const env = deps.env ?? process.env;
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const rec of records) {
    if (rec.stoppedAt) continue;
    const rt = getRuntime(rec.runtime);
    if (!rt?.instructionFiles) continue;
    const c = instructionCheck(rt.instructionFiles(rec.cwd, env), rec.cwd, {
      sharePercent: s.sharePercent,
      contextTokens: contextTokensFor(rec.model, rec.version, s.contextTokens),
      home: env.HOME,
    });
    const who = `${rec.workspace}/${rec.id}`;
    if (c.over) {
      const detail = `${who}: ${instructionWarning(c)}`;
      lines.push(`  instructions  ⚠  ${detail}`);
      checks.push({
        id: `agents:instructions:${who}`,
        status: "warn",
        detail,
        fix: `Make ${c.largest?.path ?? "the instruction files"} smaller (move detail into files the agent reads when it needs them), or raise agent_context.instruction_share_percent`,
      });
    } else
      checks.push({
        id: `agents:instructions:${who}`,
        status: "ok",
        detail: `${who}: instruction files ${sizeText(c.totalBytes)}, within ${c.sharePercent}% of a ${c.contextTokens}-token context`,
      });
  }
  if (!lines.length) return { lines: [], checks };
  return {
    lines: ["", `${title} doctor: agents' instruction files`, "", ...lines],
    checks,
  };
}

export function signingLines(
  title: string,
  readGit: () => AgentGitSettings | { off: true } | undefined = () => {
    try {
      const git = readAgentsConfig().git;
      return git?.off ? { off: true } : agentKeyInForce(git, getStateDir());
    } catch {
      return undefined;
    }
  },
  check: (g: AgentGitSettings) => SigningCheck = signingInSandbox,
): { lines: string[]; problem: boolean; checks: OnboardCheck[] } {
  const got = readGit();
  if (!got || !("signingKey" in got)) {
    const off = !!got && "off" in got;
    const detail = off
      ? "not signed: agents.git.signing is off"
      : "not signed: no agents' signing key";
    const fix = off
      ? undefined
      : "set agents.git.signing_key in config/local/user.yml to an SSH key with no passphrase, or turn on commit signing in your git (commit.gpgsign): the next agent start makes the agents' own key";
    return {
      lines: [
        "",
        `${title} doctor: agents' commit signing`,
        "",
        `  signing  ℹ  ${detail} (agents' commits and ${title}'s pin commits are unsigned)`,
        ...(fix ? [`           fix: ${fix}`] : []),
      ],
      problem: false,
      checks: [
        { id: "agents:signing", status: "ok", detail, ...(fix ? { fix } : {}) },
      ],
    };
  }
  const git = got;
  const r = check(git);
  const add = signingKeyAddLine(git);
  const lines = [
    "",
    `${title} doctor: agents' commit signing`,
    "",
    `  signing  ${r.ok ? "✓" : "✗"}  ${r.detail}`,
    `  signing  ℹ  GitHub shows them Verified once its .pub is a signing key there: ${add}`,
    "             (gh needs the admin:ssh_signing_key scope: gh auth refresh -s admin:ssh_signing_key)",
  ];
  return {
    lines,
    problem: !r.ok,
    checks: [
      {
        id: "agents:signing",
        status: r.ok ? "ok" : "fail",
        detail: r.detail,
        fix: add,
      },
    ],
  };
}

export function signingInSandbox(
  g: AgentGitSettings,
  o: {
    stateDir?: string;
    distRoot?: string;
    env?: NodeJS.ProcessEnv;
    on?: boolean;
    tmp?: string;
  } = {},
): SigningCheck {
  const env = o.env ?? process.env;
  const on =
    o.on ??
    (() => {
      try {
        return sandboxSetting(readAgentsConfig(), "den-doctor-signing");
      } catch {
        return true;
      }
    })();
  if (!on) return checkAgentSigning(g, { ...(o.tmp ? { tmp: o.tmp } : {}) });
  const input = agentSandboxInput({
    stateDir: o.stateDir ?? getStateDir(),
    distRoot: o.distRoot ?? getDistRoot(),
    env,
    agentId: "den-doctor-signing",
    readableFiles: signingReadFiles(g),
  });
  for (const f of [g.signingKey, `${g.signingKey}.pub`])
    if (fs.existsSync(f)) {
      const why = sandboxHidesFile(f, input);
      if (why)
        return {
          ok: false,
          detail: `agents can't read their signing key: ${why}`,
        };
    }
  return checkAgentSigning(g, {
    ...(o.tmp ? { tmp: o.tmp } : {}),
    wrap: (argv) => {
      const w = sandboxFor(argv, input, { on: true });
      return { argv: w.argv, env: w.env };
    },
  });
}

export function configLines(
  title: string,
  errorOf: (
    s: "agents" | "sessions" | "web",
  ) => ConfigError | null = sectionConfigError,
  deprecated: () => string[] = () => deprecatedKeys(),
  drift: () => { key: string; mine: unknown; theirs: unknown }[] = () =>
    agentsUserDrift(),
): { lines: string[]; problem: boolean; checks: OnboardCheck[] } {
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const l of deprecated()) lines.push(`  agents  ℹ  ${l}`);
  for (const d of drift())
    lines.push(
      `  agents  ℹ  agents.${d.key}: user.yml's ${JSON.stringify(d.mine)} wins over the distribution's ${JSON.stringify(d.theirs)}`,
    );
  for (const section of ["agents", "sessions", "web"] as const) {
    const e = errorOf(section);
    const issues = e
      ? e.issues.length
        ? e.issues.map((i) => `${i.file}: ${i.text}`)
        : [e.message]
      : [];
    checks.push({
      id: `config:${section}`,
      status: issues.length ? "fail" : "ok",
      detail: issues.length ? issues.join("; ") : `${section}: valid`,
    });
    for (const l of issues) lines.push(`  ${section}  ✗  ${l}`);
  }
  const problem = checks.some((c) => c.status === "fail");
  if (lines.length) lines.unshift("", `${title} doctor: config`, "");
  return { lines, problem, checks };
}

export function deprecatedKeys(
  readUser: () => { agents?: unknown } = readUserConfig,
): string[] {
  return [
    ...userYmlOrgKeys(readUser),
    ...collapseDoneKey(),
    ...teamSelfUpdateKey(),
    ...teamJudgeKey(),
  ];
}

export function teamJudgeKey(
  read: () => { agents?: unknown } = readDenConfig,
): string[] {
  try {
    const coach = (read().agents as { coach?: unknown } | undefined)?.coach;
    const judge = (coach as { judge?: unknown } | null | undefined)?.judge;
    if (!judge || typeof judge !== "object" || !("enabled" in judge)) return [];
    const file = product().configFile;
    return [
      `${file}: agents.coach.judge.enabled does nothing there: it is the person's, set in config/local/user.yml, so an agent working beside that file can't switch on sending samples to the model provider`,
    ];
  } catch {
    return [];
  }
}

export function teamSelfUpdateKey(
  read: () => { server_agent?: unknown } = readDenConfig,
  readUser: () => UserConfig = readUserConfig,
): string[] {
  try {
    const sa = read().server_agent as { self_update?: unknown } | undefined;
    if (!sa || typeof sa !== "object" || !("self_update" in sa)) return [];
    const file = product().configFile;
    const t = sa.self_update;
    const mine = readUser().server_agent;
    if (t !== "ask" && t !== "auto")
      return [
        `${file}: server_agent.self_update is ask or auto, not ${JSON.stringify(t)}; it is the person's now, set in config/local/user.yml`,
      ];
    if (mine?.self_update === undefined)
      return [
        `${file}: server_agent.self_update: ${t} is copied to config/local/user.yml at Den's next start, once; from then on it is the person's, set there`,
      ];
    if (mine.self_update_from)
      return [
        `${file}: server_agent.self_update was copied to config/local/user.yml (${mine.self_update_from}) and does nothing in ${file} now: remove it there`,
      ];
    return [
      `${file}: server_agent.self_update does nothing there: it is the person's, set in config/local/user.yml, so an agent working beside that file can't switch on its own Allow`,
    ];
  } catch {
    return [];
  }
}

export function userYmlOrgKeys(
  read: () => { agents?: unknown } = readUserConfig,
): string[] {
  try {
    const a = read().agents;
    if (!a || typeof a !== "object") return [];
    return (["subagents", "claude_ai_connectors"] as const)
      .filter((k) => k in a)
      .map(
        (k) =>
          `config/local/user.yml: agents.${k} does nothing there; it is the org's, set in ${product().configFile}`,
      );
  } catch {
    return [];
  }
}

function collapseDoneKey(): string[] {
  try {
    const h = (readDenConfig().agents as { helpers?: unknown } | undefined)
      ?.helpers;
    return h && typeof h === "object" && "collapse_done_minutes" in h
      ? [
          "agents.helpers.collapse_done_minutes no longer does anything (0.4.29): remove it. Finished helpers stay until a person clears them (Clear done).",
        ]
      : [];
  } catch {
    return [];
  }
}

function envHoldDoctorLines(): string[] {
  try {
    const hold = readAgentsConfig().envHold;
    if (!hold) return [];
    const present = shellEnvNames();
    const legacy = wouldHold(
      listAgentRecords(getStateDir()),
      hold,
      present,
      (ws) => {
        try {
          return checkProjectEnvAllow(
            ws,
            (
              workspaceEntryRaw(ws) as
                | { agents?: { env_allow?: unknown } }
                | undefined
            )?.agents?.env_allow,
          );
        } catch {
          return [];
        }
      },
    );
    return envHoldLines(readBrand().name, hold, present, legacy).lines;
  } catch {
    return [];
  }
}

export async function cmdDoctor(args: string[]): Promise<number> {
  const probe = args.includes("--probe");
  const json = args.includes("--json");
  const unknown = args.filter((a) => a !== "--probe" && a !== "--json");
  if (unknown.length) {
    const msg = `unknown argument ${unknown[0]} (doctor [--probe] [--json])`;
    if (json)
      printJson({
        ok: false,
        error: msg,
        fix: `${runnableCli()} doctor --json`,
      });
    else console.error(`✗ doctor: ${msg}`);
    return 2;
  }
  if (json) {
    if (probe) {
      printJson({
        ok: false,
        error: "--probe and --json do not combine: the probe starts sessions",
        fix: `${runnableCli()} doctor --json`,
      });
      return 2;
    }
    const { probeWebServer } = await import("../ui/cli/mcp-connect.js");
    const r = await doctorJson(
      defaultOnboardDeps((url) => probeWebServer(url)),
    );
    r.checks.push(
      ...(await whereRows(await defaultWhereDeps())).map(whereCheck),
    );
    {
      const { ptyLines, defaultPtyDeps } = await import("./doctor-ptys.js");
      const pt = await ptyLines(
        readBrand().name,
        defaultPtyDeps(getStateDir()),
      );
      r.checks.push(pt.check);
      if (pt.problem) r.ok = false;
      const { hostModuleLines, defaultHostModuleDeps } =
        await import("./doctor-ptys.js");
      const hm = await hostModuleLines(
        product().cli,
        defaultHostModuleDeps(getStateDir()),
      );
      r.checks.push(hm.check);
      if (hm.problem) r.ok = false;
      const rr = await repoRootRows();
      r.checks.push(rr.check);
      if (rr.problem) r.ok = false;
      {
        const { osUserDoctorRow } = await import("../ui/cli/os-user-command.js");
        const ou = osUserDoctorRow(product().cli);
        if (ou) {
          r.checks.push(ou.check);
          if (ou.problem) r.ok = false;
        }
      }
      r.checks.push((await heldHubLines()).check);
      r.checks.push((await tokenRefusalRow()).check);
      r.checks.push((await serverLogRow()).check);
      const bx = await gateBoxRows();
      if (bx.lines.length) r.checks.push(bx.check);
      const vm = await gateVmRows();
      if (vm.lines.length) r.checks.push(vm.check);
      r.checks.push((await throwawayRows()).check);
      const ra = await routeAgentsRows();
      if (ra.check) r.checks.push(ra.check);
      const gw = await githubWatchRow();
      if (gw.check) r.checks.push(gw.check);
    }
    {
      const { hubStatus } = await import("../hub-link/hub.js");
      const st = await hubStatus();
      const h = hubLines(st, readBrand().name);
      if (h.check) r.checks.push(h.check);
      if (st.configured) {
        const dl = await hubDeliveryDoctor();
        if (dl.check) r.checks.push(dl.check);
        const { liveAgentTokenProblems } =
          await import("../hub-link/hub-agent-tokens.js");
        r.checks.push(
          ...hubAgentTokenLines(liveAgentTokenProblems(getStateDir())).checks,
        );
      }
      r.checks.push(...(await hubAddressRows(st)).checks);
      r.checks.push(...(await previousHubRows()).checks);
      r.checks.push(
        ...hubProjectLines(
          st.configured && st.connected,
          await projectsWithHubProject(),
          product().cli,
        ).checks,
      );
      if (st.configured && st.connected) {
        const { githubCoverage } =
          await import("../hub-link/hub-github.js");
        r.checks.push(...hubGithubLines(await githubCoverage()).checks);
      }
    }
    r.checks.push(...(await projectMcpDoctor()).checks);
    {
      const sc = stackClashLines(
        await safeStackClashes(),
        readBrand().name,
        product().cli,
      );
      if (sc.check) r.checks.push(sc.check);
    }
    const cfg = configLines(readBrand().name);
    r.checks.push(...cfg.checks);
    if (cfg.problem) r.ok = false;
    const sign = signingLines(readBrand().name);
    r.checks.push(...sign.checks);
    if (sign.problem) r.ok = false;
    const checked = await doctorAddress(product().cli);
    const edges = await edgeAddresses();
    const addr = addressLines(
      readWebUrl(),
      readBrand().name,
      product().cli,
      checked,
      edges[0] ?? null,
      edges,
    );
    r.checks.push(addr.check);
    if (addr.problem) r.ok = false;
    {
      const ac = await addressCheckLines(
        readBrand().name,
        product().cli,
        {},
        checked,
      );
      if (ac.check) r.checks.push(ac.check);
      r.checks.push(
        sessionHostLines(
          readWebUrl(),
          ac.works,
          readBrand().name,
          product().cli,
          addressLastAnswered(),
        ).check,
      );
    }
    r.checks.push(
      pushContactLines(
        readWebUrl(),
        readBrand().name,
        product().cli,
        await pushSubscriptionCount(),
      ).check,
    );
    r.checks.push(selfUpdateLines(readBrand().name).check);
    {
      const rk = requestKeepLines(readBrand().name);
      if (rk.check) r.checks.push(rk.check);
    }
    {
      const ep = edgeProofLines(readBrand().name, product().cli);
      if (ep.check) r.checks.push(ep.check);
    }
    r.checks.push(...edgeRotationLines(readBrand().name).checks);
    r.checks.push(...sharedUserLines(readBrand().name).checks);
    r.checks.push(...repoSecretLines().checks);
    {
      const bl = bridgeListenLines(readBrand().name);
      if (bl.check) r.checks.push(bl.check);
    }
    r.checks.push(...instructionSizeLines(readBrand().name).checks);
    r.checks.push(...skillPackLines(readBrand().name).checks);
    r.checks.push(signinRequestLines(readBrand().name).check!);
    r.checks.push(auditReportLines(readBrand().name).check);
    r.checks.push(...attentionLostLines(readBrand().name).checks);
    const pinsCheck = oldPinsLines(readBrand().name).check;
    if (pinsCheck) r.checks.push(pinsCheck);
    r.checks.push(
      (await import("../test-installs/test-person-cli.js")).testBedLines(readBrand().name).check,
    );
    const claim = (await import("../test-installs/test-person-cli.js")).testInstallClaimLines(
      readBrand().name,
    ).check;
    if (claim) r.checks.push(claim);
    printJson(r);
    return r.ok ? 0 : 1;
  }
  const rows = doctorRows();
  for (const l of formatDoctor(rows, readBrand().name)) console.log(l);
  const held = approvalsLines(() => readMcpConfig().approvals);
  for (const l of held.lines) console.log(l);
  for (const l of restartsWaitingLines(() =>
    readRestartsWaiting(getStateDir()),
  ))
    console.log(l);
  const owner = await ownerCheck();
  console.log("");
  console.log(ownerLine(owner));
  const ownerProblem = owner.status === "fail";
  for (const l of formatWhere(
    await whereRows(await defaultWhereDeps()),
    readBrand().name,
  ))
    console.log(l);
  const { ptyLines, defaultPtyDeps } = await import("./doctor-ptys.js");
  const pty = await ptyLines(readBrand().name, defaultPtyDeps(getStateDir()));
  for (const l of pty.lines) console.log(l);
  const { hostModuleLines, defaultHostModuleDeps } =
    await import("./doctor-ptys.js");
  const hm = await hostModuleLines(
    product().cli,
    defaultHostModuleDeps(getStateDir()),
  );
  for (const l of hm.lines) console.log(l);
  const roots = await repoRootRows();
  for (const l of roots.lines) console.log(l);
  const { osUserDoctorRow } = await import("../ui/cli/os-user-command.js");
  const osUser = osUserDoctorRow(product().cli);
  if (osUser) console.log(osUser.line);
  for (const l of (await heldHubLines()).lines) console.log(l);
  for (const l of (await tokenRefusalRow()).lines) console.log(l);
  for (const l of (await serverLogRow()).lines) console.log(l);
  for (const l of (await gateBoxRows()).lines) console.log(l);
  for (const l of (await gateVmRows()).lines) console.log(l);
  for (const l of (await routeAgentsRows()).lines) console.log(l);
  {
    const tw = await throwawayRows();
    if (tw.lines.length) {
      console.log(`Throwaway containers: ${tw.check.detail}`);
      for (const l of tw.lines) console.log(l);
    }
  }
  for (const l of (await githubWatchRow()).lines) console.log(l);
  {
    const { hubStatus } = await import("../hub-link/hub.js");
    const st = await hubStatus();
    for (const l of hubLines(st, readBrand().name).lines) console.log(l);
    if (st.configured) {
      for (const l of (await hubDeliveryDoctor()).lines) console.log(l);
      const { liveAgentTokenProblems } =
        await import("../hub-link/hub-agent-tokens.js");
      for (const l of hubAgentTokenLines(liveAgentTokenProblems(getStateDir()))
        .lines)
        console.log(l);
    }
    for (const l of (await hubAddressRows(st)).lines) console.log(l);
    for (const l of (await previousHubRows()).lines) console.log(l);
    for (const l of hubProjectLines(
      st.configured && st.connected,
      await projectsWithHubProject(),
      product().cli,
    ).lines)
      console.log(l);
    if (st.configured && st.connected) {
      const { githubCoverage } = await import("../hub-link/hub-github.js");
      for (const l of hubGithubLines(await githubCoverage()).lines)
        console.log(l);
    }
  }
  for (const l of (await projectMcpDoctor()).lines) console.log(l);
  for (const l of stackClashLines(
    await safeStackClashes(),
    readBrand().name,
    product().cli,
  ).lines)
    console.log(l);
  const cfg = configLines(readBrand().name);
  for (const l of cfg.lines) console.log(l);
  const sign = signingLines(readBrand().name);
  for (const l of sign.lines) console.log(l);
  for (const l of envHoldDoctorLines()) console.log(l);
  const checked = await doctorAddress(product().cli);
  const edges = await edgeAddresses();
  const addr = addressLines(
    readWebUrl(),
    readBrand().name,
    product().cli,
    checked,
    edges[0] ?? null,
    edges,
  );
  for (const l of addr.lines) console.log(l);
  {
    const ac = await addressCheckLines(
      readBrand().name,
      product().cli,
      {},
      checked,
    );
    for (const l of ac.lines) console.log(l);
    for (const l of sessionHostLines(
      readWebUrl(),
      ac.works,
      readBrand().name,
      product().cli,
      addressLastAnswered(),
    ).lines)
      console.log(l);
    const fx = fixtureLineNow();
    if (fx) console.log(fx);
  }
  {
    const tr = testResolveDoctorLine(readTestResolveState(getStateDir()));
    if (tr) console.log(tr);
  }
  {
    let enabled = true;
    try {
      enabled = servicesRestoreOnBoot();
    } catch {
      /* empty */
    }
    const rl = restoreDoctorLine({
      enabled,
      last: readLastRestore(getStateDir()),
    });
    if (rl) console.log(rl);
    try {
      const rm = runtimeMissingDoctorLine({
        runtime: await containerRuntimeOnPath(),
        records: listDaemons(),
      });
      if (rm) console.log(rm);
    } catch {
      /* empty */
    }
  }
  for (const l of pushContactLines(
    readWebUrl(),
    readBrand().name,
    product().cli,
    await pushSubscriptionCount(),
  ).lines)
    console.log(l);
  for (const l of selfUpdateLines(readBrand().name).lines) console.log(l);
  {
    const g = await import("../gate/store.js");
    for (const l of memoryMeasureLines(g.realFreeMemory(), g.realSwapUsedGb()))
      console.log(l);
  }
  for (const l of requestKeepLines(readBrand().name).lines) console.log(l);
  for (const l of oldPinsLines(readBrand().name).lines) console.log(l);
  for (const l of edgeProofLines(readBrand().name, product().cli).lines)
    console.log(l);
  for (const l of edgeRotationLines(readBrand().name).lines) console.log(l);
  for (const l of sharedUserLines(readBrand().name).lines) console.log(l);
  for (const l of repoSecretLines().lines) console.log(l);
  for (const l of bridgeListenLines(readBrand().name).lines) console.log(l);
  for (const l of instructionSizeLines(readBrand().name).lines) console.log(l);
  for (const l of skillPackLines(readBrand().name).lines) console.log(l);
  for (const l of signinRequestLines(readBrand().name).lines) console.log(l);
  for (const l of auditReportLines(readBrand().name).lines) console.log(l);
  for (const l of attentionLostLines(readBrand().name).lines) console.log(l);
  for (const l of (await import("../test-installs/test-person-cli.js")).testBedLines(
    readBrand().name,
  ).lines)
    console.log(l);
  for (const l of (await import("../test-installs/test-person-cli.js")).testInstallClaimLines(
    readBrand().name,
  ).lines)
    console.log(l);
  for (const l of pollingLines(eventsFile(), readBrand().name)) console.log(l);
  const cli = product().cli;
  if (!probe) {
    for (const l of doctorNotes(
      cli,
      agentsConfigured(readConfigOrNull(), getStateDir()),
    ))
      console.log(l);
    return rows.some((r) => r.problem) ||
      held.problem ||
      ownerProblem ||
      pty.problem ||
      hm.problem ||
      roots.problem ||
      cfg.problem ||
      sign.problem ||
      addr.problem ||
      !!osUser?.problem
      ? 1
      : 0;
  }
  const { runEnvProbe, formatProbe } = await import("./env-probe.js");
  const { resolveDeps, plainSessionEnv } =
    await import("../sessions/sessions-command.js");
  const d = resolveDeps({});
  const results = await runEnvProbe({
    dist: d.dist,
    cli: d.cli,
    env: d.env,
    pty: d.pty,
    connect: d.connect,
    plainEnv: (caller) => plainSessionEnv(caller),
  });
  console.log("");
  console.log(chalk.bold(`${readBrand().name} doctor: session env probe`));
  console.log("");
  for (const l of formatProbe(results)) console.log(l);
  const found = results.some((r) => r.findings.length);
  return rows.some((r) => r.problem) ||
    held.problem ||
    ownerProblem ||
    pty.problem ||
    hm.problem ||
    roots.problem ||
    cfg.problem ||
    !!osUser?.problem ||
    found
    ? 1
    : 0;
}

async function routeAgentsRows() {
  try {
    const { routeAgentsRow } = await import("./doctor-route-agents.js");
    const { GateStore } = await import("../gate/store.js");
    return routeAgentsRow(new GateStore(), product().cli);
  } catch {
    return { lines: [] as string[], check: null };
  }
}

async function gateVmRows() {
  const none = {
    lines: [] as string[],
    check: { id: "gate_vms", status: "ok" as const, detail: "" },
  };
  if (process.env.DEN_GATE_VMS === "0") return none;
  try {
    const { vmLines } = await import("./doctor-vms.js");
    const { readVms } = await import("../gate/vms.js");
    const { GateStore } = await import("../gate/store.js");
    return vmLines(readVms(new GateStore().settings().vmMemoryShare));
  } catch {
    return none;
  }
}

async function gateBoxRows() {
  const { boxLines } = await import("./doctor-boxes.js");
  const { GateStore } = await import("../gate/store.js");
  try {
    return boxLines(new GateStore());
  } catch {
    return {
      lines: [] as string[],
      check: { id: "gate_boxes", status: "ok" as const, detail: "" },
    };
  }
}

async function throwawayRows() {
  const { throwawayLines } = await import("./doctor-throwaway.js");
  const { listThrowaway, realDocker, storeTag } =
    await import("../gate/ephemeral.js");
  const { GateStore } = await import("../gate/store.js");
  try {
    const store = new GateStore();
    const list = await listThrowaway(realDocker(10_000));
    const all = store.list();
    const live = new Set(all.map((e) => e.id));
    const checkouts = new Set(
      all.flatMap((e) => (e.checkout ? [e.checkout] : [])),
    );
    return throwawayLines(
      list,
      live,
      storeTag(store.dir),
      checkouts,
      store.settings().throwawaySweep,
    );
  } catch {
    return throwawayLines(null, new Set());
  }
}

async function previousHubRows(): Promise<
  ReturnType<typeof import("./doctor-hub-previous.js").previousHubLines>
> {
  const { previousHubDoctor } = await import("./doctor-hub-previous.js");
  let url: string | null = null;
  try {
    const { readHubConfig } = await import("../hub-link/hub.js");
    url = readHubConfig()?.url ?? null;
  } catch {
    /* empty */
  }
  return previousHubDoctor(getStateDir(), url);
}

async function tokenRefusalRow(): Promise<{
  lines: string[];
  check: OnboardCheck;
}> {
  const { tokenRefusalLines, readRefusalTrail } =
    await import("./doctor-token-refusals.js");
  return tokenRefusalLines(readBrand().name, readRefusalTrail(getStateDir()));
}

async function heldHubLines(): Promise<
  ReturnType<typeof import("./doctor-hub-held.js").heldLines>
> {
  const { heldLines, readHeldFile } = await import("./doctor-hub-held.js");
  let bellMinutes = 5;
  try {
    const { readHubConfig } = await import("../hub-link/hub.js");
    bellMinutes = readHubConfig()?.deliveryHeldBellMinutes ?? 5;
  } catch {
    /* empty */
  }
  return heldLines(readBrand().name, readHeldFile(getStateDir()), {
    now: Date.now(),
    bellMinutes,
  });
}

async function serverLogRow() {
  const { serverLogLines, serverLogFacts } =
    await import("./doctor-server-log.js");
  const { serverLogPath, serverLogMaxBytes } =
    await import("../logs-audit/server-log-file.js");
  let user: unknown = null;
  try {
    const { readUserConfig } = await import("../shared/den-config.js");
    user = readUserConfig();
  } catch {
    /* empty */
  }
  return serverLogLines(
    readBrand().name,
    serverLogFacts(
      serverLogPath(getStateDir()),
      serverLogMaxBytes(user),
      product().cli,
    ),
  );
}

async function repoRootRows() {
  const { repoRootLines, defaultRepoRoots } =
    await import("./doctor-repo-roots.js");
  return repoRootLines(await defaultRepoRoots(), { stateDir: getStateDir() });
}

export function memoryMeasureLines(
  free: number | null,
  swap: number | null,
): string[] {
  return free === null && swap === null
    ? [`Gate slots: ${MEMORY_NOT_MEASURED_WORDS}.`]
    : [];
}
