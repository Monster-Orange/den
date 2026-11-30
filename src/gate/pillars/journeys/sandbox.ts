
import * as fs from "fs";
import * as path from "path";
import {
  getSecretsProvider,
  namedSecretRef,
  notConfiguredMessage,
  type SecretRef,
} from "../../../secrets/stores/index.js";
import type { Environment } from "../../../shared/types/index.js";
import type { JourneyPersonaRole } from "./spec/schema.js";

import { product } from "../../../shared/product.js";
import { enginePath } from "../../../shared/engine.js";
import { getDistRoot } from "../../../shared/paths.js";
import { containsValue } from "../../../secrets/redact.js";

export const CURSOR_API_KEY_FIELD = "CURSOR_API_KEY";

export const JOURNEYS_AGENT_KEY_REF = "journeys_agent_key";

export interface CapturedSecrets {
  cursorApiKey: string;
}

export interface OpFieldRequest {
  item: string;
  vault: string;
  field: string;
  key?: string;
}

export interface CaptureSecretsDeps {
  opReadField?: (request: OpFieldRequest) => Promise<string>;
  env?: NodeJS.ProcessEnv;
  agentKeyRef?: SecretRef | null;
}

async function defaultOpReadField(request: OpFieldRequest): Promise<string> {
  return getSecretsProvider().get(request);
}

export async function captureSecrets(
  _role: JourneyPersonaRole,
  _env: Environment,
  deps: CaptureSecretsDeps = {},
): Promise<CapturedSecrets> {
  const { opReadField = defaultOpReadField, env: envVars = process.env } = deps;

  let cursorApiKey = envVars[CURSOR_API_KEY_FIELD]?.trim() ?? "";
  if (cursorApiKey.length === 0) {
    let opError = "";
    const ref =
      deps.agentKeyRef !== undefined
        ? deps.agentKeyRef
        : namedSecretRef(JOURNEYS_AGENT_KEY_REF);
    if (!ref) {
      throw new Error(
        `No Cursor API key available for journey agents.\n` +
          `  Options:\n` +
          `    • set the ${CURSOR_API_KEY_FIELD} env var\n` +
          `    • secrets backend: ${notConfiguredMessage(JOURNEYS_AGENT_KEY_REF)}\n`,
      );
    }
    try {
      cursorApiKey = (
        await opReadField({
          item: ref.item,
          vault: ref.vault,
          field: ref.field,
          ...(ref.key ? { key: ref.key } : {}),
        })
      ).trim();
    } catch (error) {
      opError = error instanceof Error ? error.message : String(error);
    }
    if (cursorApiKey.length === 0) {
      throw new Error(
        `No Cursor API key available for journey agents.\n` +
          `  Options:\n` +
          `    • CI: set the ${CURSOR_API_KEY_FIELD} env var\n` +
          `    • Local: sign in to the secrets backend (make ${product().cli}-setup-secrets) and\n` +
          `      make sure secrets.refs.${JOURNEYS_AGENT_KEY_REF} (item "${ref.item}", vault "${ref.vault}",\n` +
          `      field ${ref.field}) holds the key\n` +
          (opError ? `  Secrets backend error: ${opError}\n` : ""),
      );
    }
  }

  return { cursorApiKey };
}


const SANITIZED_EXACT: readonly string[] = [CURSOR_API_KEY_FIELD];
const SANITIZED_PATTERNS: readonly RegExp[] = [
  /^E2E_/,
  /^SMOKE_.*_TOKEN$/,
  /^AUTH0_/,
];

export const EXECUTOR_ENV_ALLOWLIST_EXACT: readonly string[] = [
  "PATH",
  "HOME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "SHELL",
  "USER",
  "LOGNAME",
  "LANG",
  "TZ",
  "TERM",
  "COLORTERM",
];
export const EXECUTOR_ENV_ALLOWLIST_PATTERNS: readonly RegExp[] = [
  /^NODE_/,
  /^NVM_/,
  /^npm_/,
  /^LC_/,
  /^JOURNEYS_/,
];

function isDenylisted(key: string): boolean {
  return (
    SANITIZED_EXACT.includes(key) ||
    SANITIZED_PATTERNS.some((pattern) => pattern.test(key))
  );
}

function isAllowlisted(key: string): boolean {
  return (
    EXECUTOR_ENV_ALLOWLIST_EXACT.includes(key) ||
    EXECUTOR_ENV_ALLOWLIST_PATTERNS.some((pattern) => pattern.test(key))
  );
}

export interface SanitizeResult {
  removed: readonly string[];
  restore(): void;
}

export function sanitizeEnvironment(
  env: NodeJS.ProcessEnv = process.env,
  baseline?: Readonly<Record<string, string | undefined>>,
): SanitizeResult {
  const saved = new Map<string, string>();
  for (const key of Object.keys(env)) {
    const remove = isDenylisted(key) || !isAllowlisted(key);
    if (remove && env[key] !== undefined) {
      saved.set(key, env[key] as string);
      delete env[key];
    }
  }
  return {
    removed: [...saved.keys()],
    restore(): void {
      for (const [key, savedValue] of saved) {
        const value = baseline ? baseline[key] : savedValue;
        if (value !== undefined) {
          env[key] = value;
        } else {
          delete env[key];
        }
      }
    },
  };
}


const DENY_SCRIPT_SOURCE = enginePath(
  "src/gate/pillars/journeys/hooks/deny-shell.cjs",
);

const DENY_SCRIPT_RELATIVE = ".cursor/hooks/deny-shell.cjs";

const CUSTOM_TOOLS_MCP_ALLOWLIST = ["custom-user-tools:*"] as const;

export interface StagedSandbox {
  dir: string;
  hooksJsonPath: string;
  permissionsJsonPath: string;
  denyScriptPath: string;
}

export interface PrepareSandboxOptions {
  baseDir?: string;
}

export function prepareSandbox(
  journeyName: string,
  options: PrepareSandboxOptions = {},
): StagedSandbox {
  const baseDir =
    options.baseDir ?? path.resolve(getDistRoot(), ".journeys-run");
  const slug = journeyName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(baseDir, `${slug}-${timestamp}`);

  const hooksDir = path.join(dir, ".cursor", "hooks");
  fs.mkdirSync(hooksDir, { recursive: true });

  const denyScriptPath = path.join(hooksDir, "deny-shell.cjs");
  fs.copyFileSync(DENY_SCRIPT_SOURCE, denyScriptPath);

  const hooksJsonPath = path.join(dir, ".cursor", "hooks.json");
  const hooksConfig = {
    version: 1,
    hooks: {
      beforeShellExecution: [
        {
          command: `node ${DENY_SCRIPT_RELATIVE}`,
          failClosed: true,
        },
      ],
    },
  };
  fs.writeFileSync(hooksJsonPath, `${JSON.stringify(hooksConfig, null, 2)}\n`);

  const permissionsJsonPath = path.join(dir, ".cursor", "permissions.json");
  const permissionsConfig = {
    mcpAllowlist: [...CUSTOM_TOOLS_MCP_ALLOWLIST],
  };
  fs.writeFileSync(
    permissionsJsonPath,
    `${JSON.stringify(permissionsConfig, null, 2)}\n`,
  );

  return { dir, hooksJsonPath, permissionsJsonPath, denyScriptPath };
}


export class SecretLeakError extends Error {
  constructor() {
    super(
      "Transcript persist blocked: content matched a live secret value. " +
        "The journey fails closed (failure_kind=infra_error).",
    );
    this.name = "SecretLeakError";
  }
}

export class TranscriptScrubber {
  private readonly secrets: string[];

  constructor(secrets: readonly string[]) {
    this.secrets = secrets.filter((value) => value.length > 0);
  }

  assertClean(text: string): void {
    if (containsValue(text, this.secrets)) throw new SecretLeakError();
  }
}

export class TranscriptWriter {
  private readonly filePath: string;
  private readonly scrubber: TranscriptScrubber;

  constructor(filePath: string, scrubber: TranscriptScrubber) {
    this.filePath = filePath;
    this.scrubber = scrubber;
  }

  async append(message: unknown): Promise<void> {
    const line = JSON.stringify(message);
    this.scrubber.assertClean(line);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.appendFileSync(this.filePath, `${line}\n`);
  }
}
