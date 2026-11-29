
import type { JourneyAssertion, JourneyProbeRequest } from "../spec/schema.js";
import { resolveExtraHeaders } from "../tools/http-tool.js";
import type { RunLedger } from "../tools/ledger.js";


export const DEFAULT_PROBE_TIMEOUT_MS = 30_000;

export interface ProbeResponse {
  status: number;
  body: unknown;
}

export type VerifierProbeClient = (
  request: JourneyProbeRequest,
) => Promise<ProbeResponse>;

export interface VerifierProbeClientOptions {
  allowedBaseUrls: string[];
  tokenProvider: () => Promise<string>;
  headersProvider?: () => Promise<Record<string, string>>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  requestTimeoutMs?: number;
}

export function buildVerifierProbeClient(
  options: VerifierProbeClientOptions,
): VerifierProbeClient {
  const {
    allowedBaseUrls,
    tokenProvider,
    headersProvider,
    fetchImpl = fetch,
    signal: deadlineSignal,
    requestTimeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
  } = options;
  if (allowedBaseUrls.length === 0) {
    throw new Error(
      "buildVerifierProbeClient requires at least one allowlisted base URL",
    );
  }

  return async (request) => {
    const isAbsolute = /^https?:\/\//i.test(request.path);
    const url = isAbsolute
      ? new URL(request.path)
      : new URL(request.path, allowedBaseUrls[0]);

    const allowed = allowedBaseUrls.some(
      (base) => url.origin === new URL(base).origin,
    );
    if (!allowed) {
      throw new Error(
        `Probe target "${url.origin}" is not an allowlisted base URL ` +
          "(verifier probes carry the same allowlist as the HTTP tool).",
      );
    }

    const token = await tokenProvider();
    const headers: Record<string, string> = {
      ...(await resolveExtraHeaders(headersProvider)),
      Authorization: `Bearer ${token}`,
    };
    const timeoutSignal = AbortSignal.timeout(requestTimeoutMs);
    const init: RequestInit = {
      method: request.method,
      headers,
      signal: deadlineSignal
        ? AbortSignal.any([deadlineSignal, timeoutSignal])
        : timeoutSignal,
    };
    if (request.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(request.body);
    }

    let response: Response;
    try {
      response = await fetchImpl(url.toString(), init);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Probe ${request.method} ${url.pathname} failed: ` +
          message.split(token).join("[REDACTED]"),
      );
    }

    const rawBody = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    let body: unknown = rawBody;
    if (contentType.includes("application/json")) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    return { status: response.status, body };
  };
}


const PLACEHOLDER_PATTERN = /\{([A-Za-z0-9_]+)\}/g;
const ID_SUFFIX = "_id";

export type PlaceholderBinding =
  | { ok: true; path: string }
  | { ok: false; missing: string[] };

export function bindPlaceholders(
  path: string,
  ledger: RunLedger,
): PlaceholderBinding {
  const missing: string[] = [];

  const bound = path.replace(PLACEHOLDER_PATTERN, (whole, name: string) => {
    const resourceType = name.endsWith(ID_SUFFIX)
      ? name.slice(0, -ID_SUFFIX.length)
      : name;
    for (let i = ledger.entries.length - 1; i >= 0; i -= 1) {
      if (ledger.entries[i].resourceType === resourceType) {
        return ledger.entries[i].id;
      }
    }
    missing.push(name);
    return whole;
  });

  return missing.length > 0
    ? { ok: false, missing }
    : { ok: true, path: bound };
}


export type JsonPathResult =
  | { resolved: true; value: unknown }
  | { resolved: false; reason: string };

type PathSegment =
  | { kind: "property"; name: string }
  | { kind: "index"; index: number }
  | { kind: "filter"; field: string; equals: string | number | boolean };

const SEGMENT_PATTERN =
  /\.([A-Za-z0-9_-]+)|\[(\d+)\]|\[\?\(@\.([A-Za-z0-9_-]+)\s*==\s*(?:'([^']*)'|"([^"]*)"|(true|false)|(-?\d+(?:\.\d+)?))\)\]/y;

function parseJsonPath(path: string): PathSegment[] | undefined {
  if (!path.startsWith("$")) {
    return undefined;
  }
  const segments: PathSegment[] = [];
  SEGMENT_PATTERN.lastIndex = 1;
  while (SEGMENT_PATTERN.lastIndex < path.length) {
    const match = SEGMENT_PATTERN.exec(path);
    if (match === null) {
      return undefined;
    }
    const [, property, index, field, single, double, boolean, numeric] = match;
    if (property !== undefined) {
      segments.push({ kind: "property", name: property });
    } else if (index !== undefined) {
      segments.push({ kind: "index", index: Number(index) });
    } else if (field !== undefined) {
      const equals =
        single ??
        double ??
        (boolean !== undefined ? boolean === "true" : Number(numeric));
      segments.push({ kind: "filter", field, equals });
    }
  }
  return segments;
}

export function evaluateJsonPath(body: unknown, path: string): JsonPathResult {
  const segments = parseJsonPath(path);
  if (segments === undefined) {
    return { resolved: false, reason: `Malformed JSONPath: ${path}` };
  }

  let current: unknown = body;
  for (const segment of segments) {
    switch (segment.kind) {
      case "property": {
        if (
          typeof current !== "object" ||
          current === null ||
          Array.isArray(current) ||
          !(segment.name in current)
        ) {
          return {
            resolved: false,
            reason: `Property "${segment.name}" not found while resolving ${path}`,
          };
        }
        current = (current as Record<string, unknown>)[segment.name];
        break;
      }
      case "index": {
        if (!Array.isArray(current) || segment.index >= current.length) {
          return {
            resolved: false,
            reason: `Index [${segment.index}] out of range while resolving ${path}`,
          };
        }
        current = current[segment.index];
        break;
      }
      case "filter": {
        if (!Array.isArray(current)) {
          return {
            resolved: false,
            reason: `Filter applied to a non-array while resolving ${path}`,
          };
        }
        current = current.filter(
          (item) =>
            typeof item === "object" &&
            item !== null &&
            (item as Record<string, unknown>)[segment.field] === segment.equals,
        );
        break;
      }
    }
  }
  return { resolved: true, value: current };
}


export interface AssertionResult {
  assertion: JourneyAssertion;
  passed: boolean;
  expected?: unknown;
  actual?: unknown;
  message?: string;
}

function failed(
  assertion: JourneyAssertion,
  message: string,
  expected?: unknown,
  actual?: unknown,
): AssertionResult {
  return { assertion, passed: false, message, expected, actual };
}

function passed(
  assertion: JourneyAssertion,
  expected?: unknown,
  actual?: unknown,
): AssertionResult {
  return { assertion, passed: true, expected, actual };
}

function resolvePath(
  assertion: JourneyAssertion & { path: string },
  response: ProbeResponse,
): { value: unknown } | { failure: AssertionResult } {
  const result = evaluateJsonPath(response.body, assertion.path);
  if (!result.resolved) {
    return { failure: failed(assertion, result.reason) };
  }
  return { value: result.value };
}

function evaluateAssertion(
  assertion: JourneyAssertion,
  response: ProbeResponse,
): AssertionResult {
  switch (assertion.kind) {
    case "http_status": {
      return response.status === assertion.equals
        ? passed(assertion, assertion.equals, response.status)
        : failed(
            assertion,
            `Expected HTTP ${assertion.equals}, got ${response.status}`,
            assertion.equals,
            response.status,
          );
    }
    case "json_path_exists": {
      const result = evaluateJsonPath(response.body, assertion.path);
      return result.resolved
        ? passed(assertion, assertion.path, result.value)
        : failed(
            assertion,
            `JSONPath ${assertion.path} did not resolve: ${result.reason}`,
            assertion.path,
          );
    }
    case "json_path_equals": {
      const resolved = resolvePath(assertion, response);
      if ("failure" in resolved) return resolved.failure;
      return resolved.value === assertion.equals
        ? passed(assertion, assertion.equals, resolved.value)
        : failed(
            assertion,
            `Value at ${assertion.path} does not equal the expected literal`,
            assertion.equals,
            resolved.value,
          );
    }
    case "json_path_contains": {
      const resolved = resolvePath(assertion, response);
      if ("failure" in resolved) return resolved.failure;
      const value = resolved.value;
      const contains =
        typeof value === "string" && typeof assertion.contains === "string"
          ? value.includes(assertion.contains)
          : Array.isArray(value) && value.includes(assertion.contains);
      return contains
        ? passed(assertion, assertion.contains, value)
        : failed(
            assertion,
            `Value at ${assertion.path} does not contain the expected target`,
            assertion.contains,
            value,
          );
    }
    case "array_min_length": {
      const resolved = resolvePath(assertion, response);
      if ("failure" in resolved) return resolved.failure;
      if (!Array.isArray(resolved.value)) {
        return failed(
          assertion,
          `Value at ${assertion.path} is not an array`,
          assertion.min,
          resolved.value,
        );
      }
      const length = resolved.value.length;
      return length >= assertion.min
        ? passed(assertion, assertion.min, length)
        : failed(
            assertion,
            `Array at ${assertion.path} has ${length} item(s); expected >= ${assertion.min}`,
            assertion.min,
            length,
          );
    }
    case "array_contains_match": {
      const resolved = resolvePath(assertion, response);
      if ("failure" in resolved) return resolved.failure;
      if (!Array.isArray(resolved.value)) {
        return failed(
          assertion,
          `Value at ${assertion.path} is not an array`,
          assertion.match,
          resolved.value,
        );
      }
      const matches = resolved.value.some(
        (item) =>
          typeof item === "object" &&
          item !== null &&
          Object.entries(assertion.match).every(
            ([field, literal]) =>
              (item as Record<string, unknown>)[field] === literal,
          ),
      );
      return matches
        ? passed(assertion, assertion.match)
        : failed(
            assertion,
            `No item in the array at ${assertion.path} matches every field predicate`,
            assertion.match,
            resolved.value,
          );
    }
  }
}

export async function runAssertions(
  assertions: readonly JourneyAssertion[],
  ledger: RunLedger,
  client: VerifierProbeClient,
): Promise<AssertionResult[]> {
  const results: AssertionResult[] = [];

  for (const assertion of assertions) {
    const binding = bindPlaceholders(assertion.request.path, ledger);
    if (!binding.ok) {
      results.push(
        failed(
          assertion,
          `Unbound placeholder(s) [${binding.missing.join(", ")}] in probe ` +
            `path "${assertion.request.path}" — no matching resource was ` +
            "recorded in the run ledger (either feed).",
        ),
      );
      continue;
    }

    let response: ProbeResponse;
    try {
      response = await client({ ...assertion.request, path: binding.path });
    } catch (error) {
      results.push(
        failed(
          assertion,
          `Probe request failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      continue;
    }

    results.push(evaluateAssertion(assertion, response));
  }

  return results;
}
