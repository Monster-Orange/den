
import * as fs from "fs";
import * as path from "path";
import { getDistRoot } from "../../../shared/paths.js";
import { CursorAgentError, type SDKMessage } from "@cursor/sdk";
import { envSelector } from "../../../projects/environment/env-selector.js";
import type { Environment } from "../../../shared/types/index.js";
import {
  captureSecrets as defaultCaptureSecrets,
  prepareSandbox as defaultPrepareSandbox,
  sanitizeEnvironment as defaultSanitizeEnvironment,
  SecretLeakError,
  TranscriptScrubber,
  TranscriptWriter,
  type CapturedSecrets,
  type SanitizeResult,
  type StagedSandbox,
} from "./sandbox.js";
import type { JourneyPersonaRole, JourneySpec } from "./spec/schema.js";
import {
  provisionBrowserSession as defaultProvisionBrowserSession,
  deriveApiTokenFromSession as defaultDeriveApiToken,
  type SessionApiToken,
} from "./tools/browser-session.js";
import {
  buildBrowserToolset as defaultBuildBrowserToolset,
  type BrowserToolset,
  type BrowserToolsetOptions,
} from "./tools/browser-tool.js";
import {
  allowedBaseUrlsFromEnv,
  allowedMethodsForSurface,
  buildScopedHttpTool as defaultBuildHttpTool,
  HTTP_TOOL_NAME,
  type ScopedHttpToolOptions,
} from "./tools/http-tool.js";
import { RunLedger } from "./tools/ledger.js";
import {
  ledgerRegistryFromApp,
  type JourneysAppConfig,
  type JourneysSessionTokenConfig,
} from "./app-config.js";
import {
  SnapshotStore,
  type SnapshotIndexEntry,
} from "./tools/snapshot-store.js";
import {
  JourneyEventBus,
  type JourneyEvent,
  type JourneyEventSink,
} from "./observability/events.js";
import {
  createMapperState,
  flushAssistantText,
  sdkMessageToEvents,
} from "./observability/sdk-mapper.js";


export interface RunUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
}

export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens?: number;
}

export interface InteractionUpdateLike {
  type: string;
  usage?: TurnUsage;
}

export interface RunResultLike {
  status: string;
  result?: string;
  error?: { message: string; code?: string };
  usage?: RunUsage;
  durationMs?: number;
}

export interface AgentRunLike {
  stream(): AsyncGenerator<unknown, void>;
  wait(): Promise<RunResultLike>;
  cancel(): Promise<void>;
  readonly usage?: RunUsage;
}

export interface AgentSendOptionsLike {
  onDelta: (args: { update: InteractionUpdateLike }) => void | Promise<void>;
}

export interface AgentLike {
  send(message: string, options: AgentSendOptionsLike): Promise<AgentRunLike>;
  close(): void;
}

export interface AgentCreateOptionsLike {
  apiKey: string;
  model: { id: string };
  local: {
    cwd: string;
    settingSources: string[];
    sandboxOptions: { enabled: boolean };
    customTools: Record<string, unknown>;
  };
}


export class JourneyPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JourneyPolicyError";
  }
}


export type FailureKind =
  | "infra_error"
  | "agent_error"
  | "budget_exceeded"
  | "budget_unverifiable";

export interface RunOutcome {
  runId: string;
  transcriptPath: string;
  eventsPath: string;
  events: readonly JourneyEvent[];
  snapshotIndex: readonly SnapshotIndexEntry[];
  ledger: RunLedger;
  usage?: RunUsage;
  durationMs: number;
  failure_kind?: FailureKind;
  error?: string;
}

export interface RunnerEnvConfigLike {
  name: string;
  baseUrls: {
    web: string;
    api: string;
    services: Record<string, string>;
  };
}

export interface RunnerTimers {
  setTimeout: (callback: () => void, ms: number) => NodeJS.Timeout;
  clearTimeout: (handle: NodeJS.Timeout) => void;
}

export interface RunnerDeps {
  loadEnvironment: (env: Environment) => Promise<RunnerEnvConfigLike>;
  captureSecrets: (
    role: JourneyPersonaRole,
    env: Environment,
  ) => Promise<CapturedSecrets>;
  provisionBrowserSession: (
    role: JourneyPersonaRole,
    env: Environment,
  ) => Promise<string>;
  deriveApiToken: (
    authFilePath: string,
    env: Environment,
    sessionToken?: JourneysSessionTokenConfig,
  ) => Promise<SessionApiToken>;
  app: JourneysAppConfig;
  sanitizeEnvironment: (baseline: NodeJS.ProcessEnv) => SanitizeResult;
  prepareSandbox: (journeyName: string) => StagedSandbox;
  createAgent: (options: AgentCreateOptionsLike) => Promise<AgentLike>;
  buildHttpTool: (options: ScopedHttpToolOptions) => unknown;
  buildBrowserToolset: (options: BrowserToolsetOptions) => BrowserToolset;
  buildEventSink: (options: {
    filePath: string;
    verbose: boolean;
    secrets: readonly string[];
  }) => JourneyEventSink;
  reportRoot: string;
  env: NodeJS.ProcessEnv;
  timers: RunnerTimers;
}

async function defaultCreateAgent(
  options: AgentCreateOptionsLike,
): Promise<AgentLike> {
  const { Agent } = await import("@cursor/sdk");
  return (await Agent.create(options as never)) as unknown as AgentLike;
}

export function defaultRunnerDeps(): RunnerDeps {
  return {
    loadEnvironment: (env) => envSelector.loadEnvironment(env),
    captureSecrets: (role, env) => defaultCaptureSecrets(role, env),
    provisionBrowserSession: (role, env) =>
      defaultProvisionBrowserSession(role, env),
    deriveApiToken: (authFilePath, env, sessionToken) =>
      defaultDeriveApiToken(authFilePath, env, sessionToken),
    app: {},
    sanitizeEnvironment: (baseline) =>
      defaultSanitizeEnvironment(process.env, baseline),
    prepareSandbox: (journeyName) => defaultPrepareSandbox(journeyName),
    createAgent: defaultCreateAgent,
    buildHttpTool: defaultBuildHttpTool,
    buildBrowserToolset: defaultBuildBrowserToolset,
    buildEventSink: ({ filePath, verbose, secrets }) =>
      new JourneyEventBus({
        filePath,
        secrets,
        liveWriter: verbose
          ? (line) => process.stdout.write(`${line}\n`)
          : undefined,
      }),
    reportRoot: path.resolve(getDistRoot(), "reports/journeys"),
    env: process.env,
    timers: { setTimeout, clearTimeout },
  };
}


function isSdkMessage(message: unknown): message is SDKMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    typeof (message as { type?: unknown }).type === "string"
  );
}

function isVerbose(value: string | undefined): boolean {
  if (value === undefined) return false;
  const v = value.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

function generateRunId(journeyName: string, now: Date = new Date()): string {
  const slug = journeyName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const rand4 = Math.random().toString(36).slice(2, 6).padEnd(4, "0");
  return `jrn-${slug}-${now.toISOString().replace(/[:.]/g, "-")}-${rand4}`;
}

function buildPersonaPrompt(spec: JourneySpec, runId: string): string {
  return [
    `You are a synthetic user executing the journey "${spec.name}".`,
    `Run id: ${runId}. Any resource you create that accepts a display name`,
    `MUST have its name prefixed with "${runId}".`,
    ``,
    `Persona brief:`,
    spec.persona.brief,
    ``,
    `Use only the mounted journey tools. Shell access is denied.`,
  ].join("\n");
}

function enforcePolicy(
  spec: JourneySpec,
  env: Environment,
  configuredModel: string,
): void {
  if (env === "production" || env === "prod") {
    throw new JourneyPolicyError(
      "Journeys never run against production — the runner hard-refuses " +
        "the production environment regardless of spec content.",
    );
  }
  if (!spec.environments.includes(env)) {
    throw new JourneyPolicyError(
      `Journey "${spec.name}" does not allow environment "${env}" — its ` +
        `environments allowlist is [${spec.environments.join(", ")}].`,
    );
  }
  if (configuredModel.length === 0) {
    throw new JourneyPolicyError(
      `No model configured for journey "${spec.name}". Declare a default ` +
        "in the spec (`model: <model-id>`) or set the JOURNEYS_MODEL env " +
        "var (operator override) — there is no invented default model.",
    );
  }
  const budgets = (spec as Partial<JourneySpec>).budgets;
  if (
    budgets === undefined ||
    typeof budgets.max_turns !== "number" ||
    typeof budgets.timeout_s !== "number" ||
    typeof budgets.max_total_tokens !== "number"
  ) {
    throw new JourneyPolicyError(
      `Journey "${spec.name}" is missing required budgets ` +
        "(max_turns, timeout_s, max_total_tokens) — budgets are fail-closed " +
        "and never defaulted.",
    );
  }
}

function mountToolsForSurface(
  spec: JourneySpec,
  httpTool: unknown,
  browserToolset: BrowserToolset | undefined,
): Record<string, unknown> {
  const tools: Record<string, unknown> = {};
  if (spec.surface === "api" || spec.surface === "mixed") {
    tools[HTTP_TOOL_NAME] = httpTool;
  }
  if (
    (spec.surface === "browser" || spec.surface === "mixed") &&
    browserToolset !== undefined
  ) {
    Object.assign(tools, browserToolset.tools);
  }
  return tools;
}

function turnTotalTokens(usage: TurnUsage): number {
  return (
    usage.inputTokens +
    usage.outputTokens +
    usage.cacheReadTokens +
    usage.cacheWriteTokens
  );
}

export class DeadlineExceededError extends Error {
  constructor() {
    super(
      "Journey wall-clock deadline (budgets.timeout_s) exceeded — the run " +
        "was aborted.",
    );
    this.name = "DeadlineExceededError";
  }
}

interface RunDeadline {
  signal: AbortSignal;
  clear(): void;
  race<T>(work: Promise<T>): Promise<T>;
}

export const CLEANUP_TIMEOUT_MS = 5_000;

async function settleBounded(
  work: Promise<unknown> | undefined,
  ms: number,
): Promise<void> {
  if (work === undefined) return;
  const observed = work.then(
    () => undefined,
    () => undefined,
  );
  let timer: NodeJS.Timeout | undefined;
  const cap = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([observed, cap]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function startDeadline(
  ms: number,
  timers: RunnerTimers,
  onExpire: () => void,
): RunDeadline {
  const controller = new AbortController();
  const handle = timers.setTimeout(() => {
    onExpire();
    controller.abort(new DeadlineExceededError());
  }, ms);

  return {
    signal: controller.signal,
    clear(): void {
      timers.clearTimeout(handle);
    },
    race<T>(work: Promise<T>): Promise<T> {
      const observeOrphan = (): void => {
        work.then(
          () => undefined,
          () => undefined,
        );
      };
      return new Promise<T>((resolve, reject) => {
        if (controller.signal.aborted) {
          observeOrphan();
          reject(new DeadlineExceededError());
          return;
        }
        const onAbort = (): void => {
          observeOrphan();
          reject(new DeadlineExceededError());
        };
        controller.signal.addEventListener("abort", onAbort, { once: true });
        work.then(
          (value) => {
            controller.signal.removeEventListener("abort", onAbort);
            resolve(value);
          },
          (error: unknown) => {
            controller.signal.removeEventListener("abort", onAbort);
            reject(error as Error);
          },
        );
      });
    },
  };
}

class BudgetEnforcer {
  private turns = 0;
  private cumulativeTotal: number | undefined;
  violation: Extract<
    FailureKind,
    "budget_exceeded" | "budget_unverifiable"
  > | null = null;

  constructor(
    private readonly budgets: JourneySpec["budgets"],
    private readonly cumulativeRunUsage: () => RunUsage | undefined,
  ) {}

  get reportedUsage(): RunUsage | undefined {
    if (this.cumulativeTotal === undefined) return undefined;
    return {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: this.cumulativeTotal,
    };
  }

  onTurnEnded(update: InteractionUpdateLike): boolean {
    if (this.violation !== null) return false;
    this.turns += 1;

    if (this.turns > this.budgets.max_turns) {
      this.violation = "budget_exceeded";
      return true;
    }

    const candidates: number[] = [];
    if (update.usage !== undefined) {
      candidates.push(
        (this.cumulativeTotal ?? 0) + turnTotalTokens(update.usage),
      );
    }
    const runTotal = this.cumulativeRunUsage()?.totalTokens;
    if (runTotal !== undefined) {
      candidates.push(runTotal);
    }

    if (candidates.length === 0) {
      this.violation = "budget_unverifiable";
      return true;
    }
    this.cumulativeTotal = Math.max(this.cumulativeTotal ?? 0, ...candidates);

    if (this.cumulativeTotal > this.budgets.max_total_tokens) {
      this.violation = "budget_exceeded";
      return true;
    }
    return false;
  }

  onTimeout(): void {
    if (this.violation === null) {
      this.violation = "budget_exceeded";
    }
  }
}

export function renderTranscriptMarkdown(
  runId: string,
  messages: readonly string[],
  snapshotIndex: readonly SnapshotIndexEntry[],
): string {
  const lines: string[] = [`# Journey transcript — ${runId}`, ""];
  let nextSnapshot = 0;

  const snapshotLine = (entry: SnapshotIndexEntry): string =>
    entry.path === null
      ? `_Snapshot ${entry.seq} (${entry.action}) suppressed${entry.masked ? " — sensitive input masked" : ""}._`
      : `![${entry.seq}-${entry.action}](${entry.path})`;

  for (const message of messages) {
    lines.push("```json", message, "```", "");
    if (nextSnapshot < snapshotIndex.length && message.includes("browser_")) {
      lines.push(snapshotLine(snapshotIndex[nextSnapshot]), "");
      nextSnapshot += 1;
    }
  }

  if (nextSnapshot < snapshotIndex.length) {
    lines.push("## Remaining snapshots", "");
    for (const entry of snapshotIndex.slice(nextSnapshot)) {
      lines.push(snapshotLine(entry), "");
    }
  }

  return lines.join("\n");
}


export async function runJourney(
  spec: JourneySpec,
  env: Environment,
  deps: Partial<RunnerDeps> = {},
): Promise<RunOutcome> {
  const resolved: RunnerDeps = { ...defaultRunnerDeps(), ...deps };
  const startedAt = Date.now();

  const modelId =
    resolved.env.JOURNEYS_MODEL?.trim() || (spec.model?.trim() ?? "");
  enforcePolicy(spec, env, modelId);

  const runId = generateRunId(spec.name);
  const reportDir = path.join(resolved.reportRoot, runId);
  const transcriptPath = path.join(reportDir, "transcript.jsonl");
  const eventsPath = path.join(reportDir, "events.jsonl");
  const snapshotStore = new SnapshotStore(reportDir);

  const verbose = isVerbose(resolved.env.JOURNEYS_VERBOSE);
  const events = resolved.buildEventSink({
    filePath: eventsPath,
    verbose,
    secrets: [],
  });

  const ledger = new RunLedger(ledgerRegistryFromApp(resolved.app), {
    onResource: (entry) =>
      events.emit({
        kind: "ledger_binding",
        resourceType: entry.resourceType,
        id: entry.id,
        method: entry.method,
        pathValue: entry.path,
        status: entry.status,
        source: entry.source,
      }),
    onUnmanagedMutation: (warning) =>
      events.emit({
        kind: "unmanaged_mutation",
        method: warning.method,
        pathValue: warning.path,
        status: warning.status,
        source: warning.source,
      }),
    onInterceptionError: (message) =>
      events.emit({ kind: "interception_error", message }),
  });

  let browserToolset: BrowserToolset | undefined;
  let agent: AgentLike | undefined;
  let activeRun: AgentRunLike | undefined;
  let sanitized: SanitizeResult | undefined;
  let secrets: CapturedSecrets | undefined;
  let sessionToken: SessionApiToken | undefined;
  let runEndedEmitted = false;

  const enforcer = new BudgetEnforcer(spec.budgets, () => activeRun?.usage);

  const deadline = startDeadline(
    spec.budgets.timeout_s * 1000,
    resolved.timers,
    () => {
      enforcer.onTimeout();
      void activeRun?.cancel().catch(() => undefined);
    },
  );

  const redactSecrets = (message: string): string => {
    let redacted = message;
    for (const value of [secrets?.cursorApiKey, sessionToken?.apiToken]) {
      if (value !== undefined && value.length > 0) {
        redacted = redacted.split(value).join("[REDACTED]");
      }
    }
    return redacted;
  };

  const outcome = (
    usage: RunUsage | undefined,
    durationMs: number | undefined,
    failureKind?: FailureKind,
    errorMessage?: string,
  ): RunOutcome => {
    const result: RunOutcome = {
      runId,
      transcriptPath,
      eventsPath,
      events: events.events,
      snapshotIndex: snapshotStore.index,
      ledger,
      usage: usage ?? enforcer.reportedUsage,
      durationMs: durationMs ?? Date.now() - startedAt,
    };
    if (failureKind !== undefined) {
      result.failure_kind = failureKind;
    }
    if (errorMessage !== undefined) {
      result.error = redactSecrets(errorMessage);
    }
    return result;
  };

  const scrubbedMessages: string[] = [];

  try {
    const envConfig = await deadline.race(resolved.loadEnvironment(env));

    const envBaseline: NodeJS.ProcessEnv = { ...process.env };
    secrets = await deadline.race(
      resolved.captureSecrets(spec.persona.role, env),
    );

    const authFilePath = await deadline.race(
      resolved.provisionBrowserSession(spec.persona.role, env),
    );
    sessionToken = await deadline.race(
      resolved.deriveApiToken(authFilePath, env, resolved.app.session_token),
    );
    events.addSecret(sessionToken.apiToken);
    events.addSecret(secrets.cursorApiKey);
    events.emit({
      kind: "run_started",
      journey: spec.name,
      env,
      surface: spec.surface,
      model: modelId,
    });

    sanitized = resolved.sanitizeEnvironment(envBaseline);

    const scrubber = new TranscriptScrubber([
      secrets.cursorApiKey,
      sessionToken.apiToken,
    ]);
    const transcriptWriter = new TranscriptWriter(transcriptPath, scrubber);
    const derivedToken = sessionToken;

    const sandbox = resolved.prepareSandbox(spec.name);

    const httpTool = resolved.buildHttpTool({
      allowedBaseUrls: allowedBaseUrlsFromEnv(envConfig),
      tokenProvider: async () => derivedToken.apiToken,
      headersProvider: async () => derivedToken.headers,
      ledger,
      allowedMethods: allowedMethodsForSurface(spec.surface),
      capabilities: (spec.http_capabilities ?? []).map((grant) => ({
        methods: grant.methods,
        pathPattern: grant.path_pattern,
      })),
      signal: deadline.signal,
    });

    if (spec.surface === "browser" || spec.surface === "mixed") {
      browserToolset = resolved.buildBrowserToolset({
        env: envConfig,
        authFilePath,
        snapshotStore,
        ledger,
        webApi: resolved.app.web_api,
      });
    }

    agent = await deadline.race(
      resolved.createAgent({
        apiKey: secrets.cursorApiKey,
        model: { id: modelId },
        local: {
          cwd: sandbox.dir,
          settingSources: ["project"],
          sandboxOptions: { enabled: false },
          customTools: mountToolsForSurface(spec, httpTool, browserToolset),
        },
      }),
    );

    const run = await deadline.race(
      agent.send(buildPersonaPrompt(spec, runId), {
        onDelta: async ({ update }) => {
          if (update.type !== "turn-ended") return;
          if (enforcer.onTurnEnded(update)) {
            await activeRun?.cancel();
          }
        },
      }),
    );
    activeRun = run;

    const mapperState = createMapperState();
    await deadline.race(
      (async () => {
        for await (const message of run.stream()) {
          const line = JSON.stringify(message);
          await transcriptWriter.append(message);
          scrubbedMessages.push(line);
          if (isSdkMessage(message)) {
            for (const body of sdkMessageToEvents(message, mapperState)) {
              events.emit(body);
            }
          }
        }
        for (const body of flushAssistantText(mapperState)) {
          events.emit(body);
        }
      })(),
    );
    const result = await deadline.race(run.wait());

    await browserToolset?.drain();

    fs.mkdirSync(reportDir, { recursive: true });
    const rendered = renderTranscriptMarkdown(
      runId,
      scrubbedMessages,
      snapshotStore.index,
    );
    scrubber.assertClean(rendered);
    fs.writeFileSync(path.join(reportDir, "transcript.md"), rendered);

    let failureKind: FailureKind | undefined;
    let agentErrorMessage: string | undefined;
    if (result.status === "error") {
      failureKind = "agent_error";
      agentErrorMessage = result.error?.message ?? "agent run failed";
      events.emit({
        kind: "agent_error",
        message: redactSecrets(agentErrorMessage),
        code: result.error?.code,
      });
    } else if (result.status === "cancelled") {
      failureKind = enforcer.violation ?? "budget_exceeded";
    }

    const finalDurationMs = result.durationMs ?? Date.now() - startedAt;
    events.emit({
      kind: "run_ended",
      failureKind,
      durationMs: finalDurationMs,
    });
    runEndedEmitted = true;

    return outcome(
      result.usage ?? run.usage,
      result.durationMs,
      failureKind,
      agentErrorMessage,
    );
  } catch (error) {
    await settleBounded(activeRun?.cancel(), CLEANUP_TIMEOUT_MS);
    if (error instanceof SecretLeakError) {
      return outcome(activeRun?.usage, undefined, "infra_error");
    }
    if (error instanceof DeadlineExceededError) {
      return outcome(
        activeRun?.usage,
        undefined,
        enforcer.violation ?? "budget_exceeded",
      );
    }
    if (error instanceof CursorAgentError) {
      return outcome(undefined, undefined, "infra_error", error.message);
    }
    return outcome(
      activeRun?.usage,
      undefined,
      "infra_error",
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    deadline.clear();
    if (!runEndedEmitted) {
      try {
        events.emit({
          kind: "run_ended",
          durationMs: Date.now() - startedAt,
        });
      } catch {
        /* empty */
      }
    }
    if (browserToolset !== undefined) {
      await browserToolset.drain().catch(() => undefined);
      await settleBounded(browserToolset.dispose(), CLEANUP_TIMEOUT_MS);
    }
    agent?.close();
    sanitized?.restore();
  }
}
