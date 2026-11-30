
import * as yaml from "yaml";
import { z } from "zod";
import {
  CURRENT_SCHEMA_VERSION,
  KNOWN_VERSIONS,
  schemaByVersion,
} from "./schema.js";
import type { ValidationError, ValidationResult } from "../../shared/types/index.js";
import { placementErrors } from "./placement.js";
import { verifyErrors, type VerifyConfig } from "../../shared/verify/config.js";
import { builtinEnvironments, orgEnvironments } from "../../shared/den-config.js";
import {
  validateLayers,
  type LayeredValidation,
  type SchemaTools,
  type ValidateLayersOptions,
} from "./validate-layers.js";


function zodPathToString(path: readonly PropertyKey[]): string {
  return path
    .map((p, i) =>
      typeof p === "number" ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`,
    )
    .join("");
}

function valueAt(data: unknown, path: readonly PropertyKey[]): unknown {
  let v: unknown = data;
  for (const k of path) {
    if (v === null || typeof v !== "object") return undefined;
    v = (v as Record<PropertyKey, unknown>)[k];
  }
  return v;
}

function kindOf(v: unknown): string {
  return v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
}

function described(v: unknown): string {
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  if (typeof v === "string") return `a string of ${n(v.length, "character")}`;
  if (Array.isArray(v)) return `an array of ${n(v.length, "item")}`;
  const k = kindOf(v);
  return k === "null" || k === "undefined"
    ? k
    : k === "object"
      ? "an object"
      : `a ${k}`;
}

function zodIssueMessage(issue: z.core.$ZodIssue, input: unknown): string {
  switch (issue.code) {
    case "invalid_type": {
      const got = valueAt(input, issue.path);
      if (got === undefined)
        return `"${String(issue.path.at(-1))}" is required`;
      return `expected ${issue.expected}, received ${kindOf(got)}`;
    }
    case "invalid_value":
      return `invalid value (${described(valueAt(input, issue.path))}) — must be one of: ${issue.values.map(String).join(", ")}`;
    case "invalid_union":
      return "value does not match any valid shape";
    default:
      return issue.message;
  }
}

function suggestionFor(issue: z.core.$ZodIssue): string | undefined {
  const pathStr = zodPathToString(issue.path);

  if (pathStr.includes("auth")) {
    return 'Valid roles are: "admin", "user", "beta"';
  }

  if (pathStr.includes("health")) {
    return 'HTTP checks need "url"; shell checks need "type: shell" and "cmd"; container checks need "type: container" and "project" + "service", or "container_name"';
  }

  return undefined;
}

export function issuesToErrors(
  issues: readonly z.core.$ZodIssue[],
  input?: unknown,
): ValidationError[] {
  return issues.map((issue) => ({
    path: zodPathToString(issue.path),
    message: zodIssueMessage(issue, input),
    suggestion: suggestionFor(issue),
  }));
}


export interface ValidateOptions {
  environments?: readonly string[];
}

function environmentsFor(opts: ValidateOptions): readonly string[] {
  if (opts.environments) return opts.environments;
  try {
    return orgEnvironments();
  } catch {
    return builtinEnvironments();
  }
}

export function validateManifest(
  input: unknown,
  opts: ValidateOptions = {},
): ValidationResult {
  let parsed: unknown = input;
  if (typeof input === "string") {
    try {
      parsed = yaml.parse(input);
    } catch (err: unknown) {
      return {
        valid: false,
        version: 1,
        errors: [
          {
            path: "",
            message: `Could not parse YAML: ${(err as Error).message}`,
          },
        ],
        warnings: [],
      };
    }
  }

  const rawVersion =
    parsed !== null &&
    typeof parsed === "object" &&
    "version" in (parsed as object)
      ? (parsed as Record<string, unknown>).version
      : undefined;

  const detectedVersion = rawVersion === undefined ? 1 : Number(rawVersion);

  const warnings: ValidationError[] = [];

  const isKnown = KNOWN_VERSIONS.includes(
    detectedVersion as (typeof KNOWN_VERSIONS)[number],
  );
  if (rawVersion !== undefined && !isKnown) {
    warnings.push({
      path: "version",
      message: `Unknown schema version ${detectedVersion}. Validating against v${CURRENT_SCHEMA_VERSION} (latest known).`,
    });
  }

  const schema =
    schemaByVersion[detectedVersion] ?? schemaByVersion[CURRENT_SCHEMA_VERSION];

  const result = schema.safeParse(parsed);

  if (result.success) {
    const envs = environmentsFor(opts);
    const placement = placementErrors(parsed, envs);
    const verify = (result.data as { verify?: VerifyConfig }).verify;
    const errors = [
      ...placement,
      ...(verify ? verifyErrors(verify, envs) : []),
    ];
    if (errors.length > 0)
      return {
        valid: false,
        version: detectedVersion,
        errors,
        warnings,
      };
    return {
      valid: true,
      version: detectedVersion,
      errors: [],
      warnings,
    };
  }

  const errors = issuesToErrors(result.error.issues, parsed);

  return {
    valid: false,
    version: detectedVersion,
    errors,
    warnings,
  };
}


const schemaTools: SchemaTools = {
  version: CURRENT_SCHEMA_VERSION,
  schema: schemaByVersion[CURRENT_SCHEMA_VERSION],
  validate: (input) => validateManifest(input),
  issuesToErrors: (issues, input) => issuesToErrors(issues, input),
};

export function validateManifestLayers(
  repoPath: string,
  opts: ValidateLayersOptions = {},
): LayeredValidation {
  return validateLayers(schemaTools, repoPath, opts);
}
