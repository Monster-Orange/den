
import * as fs from "fs";
import * as path from "path";
import type { Environment } from "../../../shared/types/index.js";
import {
  discoverJourneySpecs,
  type DiscoveredJourneySpec,
} from "./discover.js";
import { extractFrictionPoints } from "./report/friction.js";
import {
  collectJourneyReport,
  finalizeJourneyReport,
  type CollectedJourneyReport,
} from "./report/results.js";
import {
  writeJourneysJUnitXml,
  type JourneysJUnitCase,
} from "./report/junit.js";
import {
  runJourney,
  type RunnerDeps,
  type RunnerEnvConfigLike,
  type RunOutcome,
} from "./runner.js";
import type { JourneyPersonaRole, JourneySpec } from "./spec/schema.js";
import type { JourneysSessionTokenConfig } from "./app-config.js";
import type { CapturedSecrets } from "./sandbox.js";
import type { SessionApiToken } from "./tools/browser-session.js";
import { teardownLedger, type TeardownReport } from "./teardown.js";
import { allowedBaseUrlsFromEnv } from "./tools/http-tool.js";
import type { RunLedger } from "./tools/ledger.js";
import {
  buildVerifierProbeClient,
  type VerifierProbeClient,
  type VerifierProbeClientOptions,
} from "./verify/assertions.js";
import { verifyJourney, type Verdict } from "./verify/verdict.js";

import { product } from "../../../shared/product.js";

export const EXIT_ALL_PASSED = 0;
export const EXIT_INFRA_ERROR = 1;
export const EXIT_JOURNEY_FAILED = 2;
export const EXIT_NO_SPECS = 3;


const KNOWN_ENVIRONMENTS: readonly Environment[] = [
  "local",
  "dev",
  "sandbox",
  "staging",
  "beta",
  "prod",
  "production",
];

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

export interface ParsedCliArgs {
  env: Environment;
  journey?: string;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const envValues: string[] = [];
  let journey: string | undefined;

  for (const arg of argv) {
    if (arg.startsWith("--env=")) {
      envValues.push(arg.slice("--env=".length));
    } else if (arg.startsWith("--journey=")) {
      journey = arg.slice("--journey=".length);
    } else {
      throw new CliUsageError(
        `Unrecognized argument "${arg}". ` +
          "Usage: run.ts --env=<env> [--journey=<name>]",
      );
    }
  }

  if (envValues.length === 0) {
    throw new CliUsageError(
      "--env is required (exactly one environment per invocation). " +
        "Usage: run.ts --env=<env> [--journey=<name>]",
    );
  }
  if (envValues.length > 1) {
    throw new CliUsageError(
      "Exactly one --env per invocation — journeys never fan out across " +
        `environments (got: ${envValues.join(", ")}).`,
    );
  }

  const env = envValues[0];
  if (!(KNOWN_ENVIRONMENTS as readonly string[]).includes(env)) {
    throw new CliUsageError(
      `Unknown environment "${env}". Known: ${KNOWN_ENVIRONMENTS.join(", ")}.`,
    );
  }

  const parsed: ParsedCliArgs = { env: env as Environment };
  if (journey !== undefined) {
    parsed.journey = journey;
  }
  return parsed;
}


export function transcriptContainsSecret(
  contents: string,
  secrets: readonly string[],
): boolean {
  return secrets.some(
    (secret) => secret.length > 0 && contents.includes(secret),
  );
}


export interface EntrypointDeps {
  discoverSpecs: () => DiscoveredJourneySpec[];
  loadEnvironment: (env: Environment) => Promise<RunnerEnvConfigLike>;
  captureSecrets: (
    role: JourneyPersonaRole,
    env: Environment,
  ) => Promise<CapturedSecrets>;
  deriveApiToken: (
    authFilePath: string,
    env: Environment,
    sessionToken?: JourneysSessionTokenConfig,
  ) => Promise<SessionApiToken>;
  runJourney: (
    spec: JourneySpec,
    env: Environment,
    deps: Partial<RunnerDeps>,
  ) => Promise<RunOutcome>;
  buildProbeClient: (
    options: VerifierProbeClientOptions,
  ) => VerifierProbeClient;
  verifyJourney: typeof verifyJourney;
  teardownLedger: typeof teardownLedger;
  collectReport: typeof collectJourneyReport;
  finalizeReport: (
    collected: CollectedJourneyReport,
    teardown: TeardownReport | undefined,
  ) => ReturnType<typeof finalizeJourneyReport>;
  writeJUnit: (cases: readonly JourneysJUnitCase[]) => Promise<string>;
  extractFriction: typeof extractFrictionPoints;
  readFileIfExists: (filePath: string) => string | undefined;
  log: (message: string) => void;
  logError: (message: string) => void;
}

function defaultReadFileIfExists(filePath: string): string | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  return fs.readFileSync(filePath, "utf8");
}

export function defaultEntrypointDeps(): EntrypointDeps {
  return {
    discoverSpecs: () => discoverJourneySpecs(),
    loadEnvironment: async (env) => {
      const { envSelector } =
        await import("../../../projects/environment/env-selector.js");
      return envSelector.loadEnvironment(env);
    },
    captureSecrets: async (role, env) => {
      const { captureSecrets } = await import("./sandbox.js");
      return captureSecrets(role, env);
    },
    deriveApiToken: async (authFilePath, env, sessionToken) => {
      const { deriveApiTokenFromSession } =
        await import("./tools/browser-session.js");
      return deriveApiTokenFromSession(authFilePath, env, sessionToken);
    },
    runJourney,
    buildProbeClient: buildVerifierProbeClient,
    verifyJourney,
    teardownLedger,
    collectReport: collectJourneyReport,
    finalizeReport: (collected, teardown) =>
      finalizeJourneyReport(collected, teardown),
    writeJUnit: (cases) => writeJourneysJUnitXml(cases),
    extractFriction: extractFrictionPoints,
    readFileIfExists: defaultReadFileIfExists,
    log: (message) => console.log(message),
    logError: (message) => console.error(message),
  };
}


type JourneyStatus = "passed" | "failed" | "infra";

interface JourneyExecution {
  status: JourneyStatus;
  junitCase?: JourneysJUnitCase;
}

function parseTranscriptLines(contents: string | undefined): unknown[] {
  if (contents === undefined) return [];
  const lines: unknown[] = [];
  for (const line of contents.split("\n")) {
    if (line.trim().length === 0) continue;
    try {
      lines.push(JSON.parse(line));
    } catch {
      /* empty */
    }
  }
  return lines;
}

function statusOf(verdict: Verdict): JourneyStatus {
  if (verdict.passed) return "passed";
  return verdict.failure_kind === "infra_error" ? "infra" : "failed";
}

async function executeJourney(
  discovered: DiscoveredJourneySpec,
  env: Environment,
  envConfig: RunnerEnvConfigLike,
  deps: EntrypointDeps,
): Promise<JourneyExecution> {
  const { spec } = discovered;
  deps.log(`▶ journey ${spec.name} (${spec.surface}) — env=${env}`);

  let secrets: CapturedSecrets | undefined;
  let sessionToken: SessionApiToken | undefined;
  const cachingCaptureSecrets = async (
    role: JourneyPersonaRole,
    targetEnv: Environment,
  ): Promise<CapturedSecrets> => {
    secrets = await deps.captureSecrets(role, targetEnv);
    return secrets;
  };
  const cachingDeriveApiToken = async (
    authFilePath: string,
    targetEnv: Environment,
    sessionTokenConfig?: JourneysSessionTokenConfig,
  ): Promise<SessionApiToken> => {
    sessionToken = await deps.deriveApiToken(
      authFilePath,
      targetEnv,
      sessionTokenConfig,
    );
    return sessionToken;
  };

  let outcome: RunOutcome | undefined;
  let verdict: Verdict | undefined;
  let collected: CollectedJourneyReport | undefined;
  let junitCase: JourneysJUnitCase | undefined;
  let crashed: Error | undefined;

  const buildClient = (): VerifierProbeClient =>
    deps.buildProbeClient({
      allowedBaseUrls: allowedBaseUrlsFromEnv(envConfig),
      tokenProvider: async () => {
        if (sessionToken === undefined) {
          throw new Error(
            "No session API token available — runJourney never derived one",
          );
        }
        return sessionToken.apiToken;
      },
      headersProvider: async () => {
        if (sessionToken === undefined) {
          throw new Error(
            "No session headers available — runJourney never derived them",
          );
        }
        return sessionToken.headers;
      },
    });

  try {
    outcome = await deps.runJourney(spec, env, {
      captureSecrets: cachingCaptureSecrets,
      deriveApiToken: cachingDeriveApiToken,
      app: discovered.app,
    });

    if (outcome.error !== undefined) {
      deps.logError(
        `✖ journey ${spec.name} run error (${outcome.failure_kind ?? "unknown"}): ${outcome.error}`,
      );
    }

    verdict = await deps.verifyJourney(
      spec.success.assertions,
      outcome,
      buildClient(),
    );

    const transcriptContents = deps.readFileIfExists(outcome.transcriptPath);
    const renderedContents = deps.readFileIfExists(
      path.join(path.dirname(outcome.transcriptPath), "transcript.md"),
    );
    const eventsContents = deps.readFileIfExists(outcome.eventsPath);
    const secretValues = [secrets?.cursorApiKey, sessionToken?.apiToken].filter(
      (value): value is string => value !== undefined,
    );
    const leaked = [transcriptContents, renderedContents, eventsContents].some(
      (contents) =>
        contents !== undefined &&
        transcriptContainsSecret(contents, secretValues),
    );
    if (leaked) {
      deps.logError(
        `✖ journey ${spec.name}: a live secret value was found in the ` +
          "persisted transcript — failing closed as infra_error.",
      );
      outcome.failure_kind = "infra_error";
      verdict = { ...verdict, passed: false, failure_kind: "infra_error" };
    }

    const friction = deps.extractFriction({
      transcript: parseTranscriptLines(transcriptContents),
      snapshotIndex: outcome.snapshotIndex,
      budgets: spec.budgets,
    });

    collected = deps.collectReport({
      spec,
      env,
      outcome,
      verdict,
      frictionPoints: friction,
    });
  } catch (error) {
    crashed = error instanceof Error ? error : new Error(String(error));
    deps.logError(`✖ journey ${spec.name} crashed: ${crashed.message}`);
  } finally {
    let teardown: TeardownReport | undefined;
    if (outcome !== undefined && sessionToken !== undefined) {
      try {
        teardown = await deps.teardownLedger(
          outcome.ledger as RunLedger,
          async (request) => {
            const response = await buildClient()({
              method: request.method as
                | "GET"
                | "POST"
                | "PUT"
                | "PATCH"
                | "DELETE",
              path: request.path,
            });
            return { status: response.status };
          },
        );
      } catch (error) {
        deps.logError(
          `✖ journey ${spec.name} teardown crashed: ` +
            `${error instanceof Error ? error.message : String(error)}`,
        );
        crashed ??= error instanceof Error ? error : new Error(String(error));
      }
    }

    if (outcome !== undefined) {
      if (collected === undefined) {
        verdict = {
          passed: false,
          failure_kind: outcome.failure_kind ?? "infra_error",
          results: [],
        };
        collected = deps.collectReport({
          spec,
          env,
          outcome,
          verdict,
          frictionPoints: [],
        });
      }
      try {
        const finalized = await deps.finalizeReport(collected, teardown);
        junitCase = finalized.junitCase;
        deps.log(`  report: ${finalized.reportPath}`);
        if (outcome !== undefined) {
          deps.log(`  events: ${outcome.eventsPath}`);
        }
      } catch (error) {
        deps.logError(
          `✖ journey ${spec.name} report finalization failed: ` +
            `${error instanceof Error ? error.message : String(error)}`,
        );
        crashed ??= error instanceof Error ? error : new Error(String(error));
      }
    }
  }

  if (crashed !== undefined || verdict === undefined) {
    const execution: JourneyExecution = { status: "infra" };
    if (junitCase !== undefined) execution.junitCase = junitCase;
    return execution;
  }

  const status = statusOf(verdict);
  deps.log(
    status === "passed"
      ? `✔ journey ${spec.name} passed`
      : `✖ journey ${spec.name} ${status === "infra" ? "hit an infra error" : "failed"}` +
          (verdict.failure_kind !== undefined
            ? ` (failure_kind=${verdict.failure_kind})`
            : ""),
  );
  const execution: JourneyExecution = { status };
  if (junitCase !== undefined) execution.junitCase = junitCase;
  return execution;
}


export async function runJourneysCli(
  argv: readonly string[],
  deps: EntrypointDeps = defaultEntrypointDeps(),
): Promise<number> {
  let args: ParsedCliArgs;
  try {
    args = parseCliArgs(argv);
  } catch (error) {
    deps.logError(error instanceof Error ? error.message : String(error));
    return EXIT_INFRA_ERROR;
  }

  let discovered: DiscoveredJourneySpec[];
  try {
    discovered = deps.discoverSpecs();
  } catch (error) {
    deps.logError(
      `Journey spec discovery failed: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
    return EXIT_INFRA_ERROR;
  }

  if (args.journey !== undefined) {
    const requested = args.journey;
    const slash = requested.indexOf("/");
    if (slash !== -1) {
      const repo = requested.slice(0, slash);
      const name = requested.slice(slash + 1);
      discovered = discovered.filter(
        (entry) => entry.repoName === repo && entry.spec.name === name,
      );
      if (discovered.length === 0) {
        deps.logError(
          `No discovered journey "${name}" in repo "${repo}". Check the ` +
            "spec name and that the repo is registered (make register-repos).",
        );
        return EXIT_NO_SPECS;
      }
    } else {
      const matches = discovered.filter(
        (entry) => entry.spec.name === requested,
      );
      if (matches.length === 0) {
        deps.logError(
          `No discovered journey named "${requested}". Check the spec name ` +
            "and that its repo is registered (make register-repos).",
        );
        return EXIT_NO_SPECS;
      }
      const repos = [...new Set(matches.map((entry) => entry.repoName))];
      if (repos.length > 1) {
        deps.logError(
          `Journey name "${requested}" is ambiguous — declared by repos ` +
            `[${repos.join(", ")}]. Qualify it as <repo>/<name> ` +
            `(e.g. --journey=${repos[0]}/${requested}).`,
        );
        return EXIT_INFRA_ERROR;
      }
      discovered = matches;
    }
  }

  if (discovered.length === 0) {
    deps.logError(
      "No journey specs discovered across registered repos. Register the " +
        `spec-hosting repo (make register-repos) and check its ${product().manifestYml} ` +
        "journeys: block — zero specs is never a pass.",
    );
    return EXIT_NO_SPECS;
  }

  const runnable: DiscoveredJourneySpec[] = [];
  for (const entry of discovered) {
    if (entry.spec.environments.includes(args.env)) {
      runnable.push(entry);
    } else {
      deps.log(
        `↷ skipping ${entry.spec.name}: environments allowlist ` +
          `[${entry.spec.environments.join(", ")}] excludes "${args.env}"`,
      );
    }
  }

  if (runnable.length === 0) {
    deps.logError(
      `0 of ${discovered.length} discovered journeys allow env "${args.env}" ` +
        "— nothing ran (never silent green).",
    );
    return EXIT_NO_SPECS;
  }

  let envConfig: RunnerEnvConfigLike;
  try {
    envConfig = await deps.loadEnvironment(args.env);
  } catch (error) {
    deps.logError(
      `Failed to load environment "${args.env}": ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
    return EXIT_INFRA_ERROR;
  }

  const executions: JourneyExecution[] = [];
  for (const entry of runnable) {
    executions.push(await executeJourney(entry, args.env, envConfig, deps));
  }

  const junitCases = executions.flatMap((execution) =>
    execution.junitCase !== undefined ? [execution.junitCase] : [],
  );
  if (junitCases.length > 0) {
    try {
      const junitPath = await deps.writeJUnit(junitCases);
      deps.log(`JUnit: ${junitPath}`);
    } catch (error) {
      deps.logError(
        `Failed to write the JUnit report: ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
      return EXIT_INFRA_ERROR;
    }
  }

  const infra = executions.filter((e) => e.status === "infra").length;
  const failed = executions.filter((e) => e.status === "failed").length;
  const passedCount = executions.length - infra - failed;
  deps.log(
    `journeys: ${passedCount} passed, ${failed} failed, ${infra} infra ` +
      `error(s) — env=${args.env}`,
  );

  if (infra > 0) return EXIT_INFRA_ERROR;
  if (failed > 0) return EXIT_JOURNEY_FAILED;
  return EXIT_ALL_PASSED;
}


const isMainModule = /[\\/]pillars[\\/]journeys[\\/]run\.(ts|js)$/.test(
  process.argv[1] ?? "",
);

if (isMainModule) {
  runJourneysCli(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      console.error(
        error instanceof Error ? (error.stack ?? error.message) : String(error),
      );
      process.exitCode = EXIT_INFRA_ERROR;
    });
}
