
import * as fs from "fs";
import * as yaml from "yaml";
import { z } from "zod";
import { journeySpecSchema } from "./schema.js";
import type { JourneySpec } from "./schema.js";
import type { ValidationError } from "../../../../shared/types/index.js";


export class JourneySpecError extends Error {
  readonly errors: ValidationError[];
  readonly filePath?: string;

  constructor(errors: ValidationError[], filePath?: string) {
    const location = filePath ? ` at ${filePath}` : "";
    const detail = errors
      .map((e) => (e.path ? `  - ${e.path}: ${e.message}` : `  - ${e.message}`))
      .join("\n");
    super(`Invalid journey spec${location}:\n${detail}`);
    this.name = "JourneySpecError";
    this.errors = errors;
    this.filePath = filePath;
  }
}


function zodPathToString(path: ReadonlyArray<PropertyKey>): string {
  return path
    .map((p, i) =>
      typeof p === "number" ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`,
    )
    .join("");
}

function zodIssueMessage(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case "invalid_type":
      if (issue.message.endsWith("received undefined")) {
        return `"${String(issue.path.at(-1))}" is required`;
      }
      return issue.message;
    case "invalid_value":
      return `invalid value — must be one of: ${issue.values
        .map((v) => String(v))
        .join(", ")}`;
    case "unrecognized_keys":
      return `unrecognized key(s): ${issue.keys.join(", ")}`;
    default:
      return issue.message;
  }
}

function collectIssues(
  issues: ReadonlyArray<z.core.$ZodIssue>,
  out: ValidationError[],
): void {
  for (const issue of issues) {
    if (issue.code === "invalid_union") {
      const nested = issue.errors.flat();
      if (nested.length > 0) {
        collectIssues(nested, out);
        continue;
      }
    }
    out.push({
      path: zodPathToString(issue.path),
      message: zodIssueMessage(issue),
    });
  }
}


export function parseJourneySpec(
  input: unknown,
  filePath?: string,
): JourneySpec {
  let parsed: unknown = input;
  if (typeof input === "string") {
    try {
      parsed = yaml.parse(input);
    } catch (err: unknown) {
      throw new JourneySpecError(
        [
          {
            path: "",
            message: `Could not parse YAML: ${(err as Error).message}`,
          },
        ],
        filePath,
      );
    }
  }

  const result = journeySpecSchema.safeParse(parsed);
  if (result.success) {
    return result.data;
  }

  const errors: ValidationError[] = [];
  collectIssues(result.error.issues, errors);
  throw new JourneySpecError(errors, filePath);
}

export function loadJourneySpec(filePath: string): JourneySpec {
  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch (err: unknown) {
    throw new JourneySpecError(
      [
        {
          path: "",
          message: `Could not read journey spec file: ${(err as Error).message}`,
        },
      ],
      filePath,
    );
  }
  return parseJourneySpec(content, filePath);
}
