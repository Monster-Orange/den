
import type { SDKCustomTool, SDKJsonValue } from "@cursor/sdk";
import { RunLedger, sanitizePath, type HttpMethod } from "./ledger.js";

export const HTTP_TOOL_NAME = "http_request";

export const DEFAULT_MAX_RESPONSE_BYTES = 32_768;

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

const KNOWN_METHODS: ReadonlySet<string> = new Set([
  "GET",
  "HEAD",
  "OPTIONS",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

export function allowedMethodsForSurface(
  surface: "browser" | "api" | "mixed",
): readonly HttpMethod[] {
  return surface === "browser" ? ["GET"] : ["GET", "POST", "PUT", "PATCH"];
}


const GRANTABLE_METHODS: ReadonlySet<string> = new Set([
  "POST",
  "PUT",
  "PATCH",
]);

export interface HttpCapabilityGrant {
  methods: readonly HttpMethod[];
  pathPattern: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pathPatternToRegExp(pattern: string): RegExp {
  const source = pattern.split("*").map(escapeRegExp).join("[^/]+");
  return new RegExp(`^${source}$`);
}

function hidesEncodedPathStructure(pathname: string): boolean {
  for (const rawSegment of pathname.split("/")) {
    let current = rawSegment;
    for (;;) {
      current = current.normalize("NFKC");
      if (
        /[/\\]/.test(current) ||
        current === "." ||
        current === ".." ||
        [...current].some((character) => {
          const code = character.charCodeAt(0);
          return code <= 0x1f || code === 0x7f;
        })
      ) {
        return true;
      }
      const hasEscape = /%[0-9A-Fa-f]{2}/.test(current);
      if (!hasEscape) {
        if (
          current.includes("%") &&
          (current === rawSegment ||
            /%[^0-9A-Fa-f]|%[0-9A-Fa-f]$/.test(current))
        ) {
          return true;
        }
        break;
      }
      let next: string;
      try {
        next = decodeURIComponent(current);
      } catch {
        return true;
      }
      current = next;
    }
  }
  return false;
}

interface CompiledGrant {
  methods: ReadonlySet<string>;
  pattern: RegExp;
}

function compileGrants(
  grants: readonly HttpCapabilityGrant[],
): CompiledGrant[] {
  return grants.map((grant) => {
    for (const method of grant.methods) {
      if (!GRANTABLE_METHODS.has(method)) {
        throw new Error(
          `HTTP capability grants may only cover POST/PUT/PATCH — got ` +
            `"${method}" for pattern "${grant.pathPattern}". GET is ` +
            "origin-wide by design and DELETE is harness-only (teardown).",
        );
      }
    }
    return {
      methods: new Set(grant.methods),
      pattern: pathPatternToRegExp(grant.pathPattern),
    };
  });
}

export interface HttpToolEnvBaseUrls {
  baseUrls: {
    web?: string;
    api: string;
    services: Record<string, string>;
  };
}

export function allowedBaseUrlsFromEnv(env: HttpToolEnvBaseUrls): string[] {
  return [env.baseUrls.api, ...Object.values(env.baseUrls.services)];
}

export interface ScopedHttpToolOptions {
  allowedBaseUrls: string[];
  tokenProvider: () => Promise<string>;
  headersProvider?: () => Promise<Record<string, string>>;
  ledger: RunLedger;
  maxResponseBytes?: number;
  allowedMethods?: readonly HttpMethod[];
  capabilities?: readonly HttpCapabilityGrant[];
  signal?: AbortSignal;
  requestTimeoutMs?: number;
}

export type HttpToolErrorCode =
  | "INVALID_ARGS"
  | "METHOD_NOT_ALLOWED"
  | "CAPABILITY_NOT_GRANTED"
  | "HOST_NOT_ALLOWLISTED"
  | "REQUEST_FAILED";

export interface HttpToolPayload {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  truncated?: boolean;
  error?: { code: HttpToolErrorCode; message: string };
}

export interface HttpToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

function textResult(payload: HttpToolPayload, isError = false): HttpToolResult {
  const result: HttpToolResult = {
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
  if (isError) {
    result.isError = true;
  }
  return result;
}

function errorResult(code: HttpToolErrorCode, message: string): HttpToolResult {
  return textResult({ error: { code, message } }, true);
}

function resolveAllowlistedUrl(
  pathOrUrl: string,
  allowedBaseUrls: string[],
): URL | undefined {
  const isAbsolute = /^https?:\/\//i.test(pathOrUrl);
  const target = isAbsolute
    ? new URL(pathOrUrl)
    : new URL(pathOrUrl, allowedBaseUrls[0]);

  for (const base of allowedBaseUrls) {
    if (target.origin === new URL(base).origin) {
      return target;
    }
  }
  return undefined;
}

export async function resolveExtraHeaders(
  provider: (() => Promise<Record<string, string>>) | undefined,
): Promise<Record<string, string>> {
  if (provider === undefined) return {};
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(await provider())) {
    const trimmed = value.trim();
    if (trimmed.length > 0) out[name] = trimmed;
  }
  return out;
}

export function buildScopedHttpTool(
  options: ScopedHttpToolOptions,
): SDKCustomTool {
  const {
    allowedBaseUrls,
    tokenProvider,
    headersProvider,
    ledger,
    maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
    allowedMethods = allowedMethodsForSurface("api"),
    capabilities = [],
    signal: deadlineSignal,
    requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  } = options;
  if (allowedBaseUrls.length === 0) {
    throw new Error(
      "buildScopedHttpTool requires at least one allowlisted base URL",
    );
  }
  if (allowedMethods.includes("DELETE")) {
    throw new Error(
      "The agent-facing HTTP tool never performs DELETE — cleanup is " +
        "harness-only via the teardown client. Remove DELETE from " +
        "allowedMethods.",
    );
  }
  const allowedMethodSet: ReadonlySet<string> = new Set(allowedMethods);
  const grants = compileGrants(capabilities);
  const grantedMethods = new Set(grants.flatMap((grant) => [...grant.methods]));
  const advertisedMethods = allowedMethods.filter(
    (method) => !GRANTABLE_METHODS.has(method) || grantedMethods.has(method),
  );

  return {
    description:
      "Make an authenticated HTTP request to the app's API. Only " +
      "allowlisted API base URLs are reachable; authentication is " +
      "handled for you — never supply credentials. Relative paths resolve " +
      "against the primary API base URL.",
    inputSchema: {
      type: "object",
      properties: {
        method: {
          type: "string",
          enum: [...advertisedMethods],
          description: "HTTP method (only the listed methods are permitted)",
        },
        path_or_url: {
          type: "string",
          description:
            "API path (e.g. /api/v1/items) or absolute URL under an " +
            "allowlisted base URL",
        },
        body: {
          type: "object",
          description: "Optional JSON request body",
        },
        query: {
          type: "object",
          description: "Optional query parameters (string values)",
          additionalProperties: { type: "string" },
        },
      },
      required: ["method", "path_or_url"],
      additionalProperties: false,
    },
    execute: async (args: Record<string, SDKJsonValue>) => {
      const method = typeof args.method === "string" ? args.method : "";
      const pathOrUrl =
        typeof args.path_or_url === "string" ? args.path_or_url : "";

      if (!KNOWN_METHODS.has(method)) {
        return errorResult(
          "INVALID_ARGS",
          `Unsupported method "${method}". Allowed: ${[...advertisedMethods].join(", ")}.`,
        );
      }
      if (method === "DELETE") {
        return errorResult(
          "METHOD_NOT_ALLOWED",
          "DELETE is never available to journey agents — resource cleanup " +
            "is performed harness-side by the run's teardown over the " +
            "resource ledger.",
        );
      }
      if (!allowedMethodSet.has(method)) {
        return errorResult(
          "METHOD_NOT_ALLOWED",
          `Method "${method}" is not permitted for this journey. ` +
            `Allowed: ${[...advertisedMethods].join(", ")}.`,
        );
      }
      if (pathOrUrl.length === 0) {
        return errorResult("INVALID_ARGS", "path_or_url is required.");
      }

      let url: URL | undefined;
      try {
        url = resolveAllowlistedUrl(pathOrUrl, allowedBaseUrls);
      } catch {
        return errorResult("INVALID_ARGS", `Malformed URL: ${pathOrUrl}`);
      }
      if (url === undefined) {
        return errorResult(
          "HOST_NOT_ALLOWLISTED",
          `Host "${new URL(pathOrUrl, allowedBaseUrls[0]).host}" is not an ` +
            "allowlisted API base URL.",
        );
      }

      if (GRANTABLE_METHODS.has(method)) {
        if (hidesEncodedPathStructure(url.pathname)) {
          return errorResult(
            "CAPABILITY_NOT_GRANTED",
            `${method} ${url.pathname} contains percent-encoded path ` +
              "structure (encoded separators or dot segments) that could " +
              "expand beyond the granted route after server-side " +
              "decoding. Use literal, singly-encoded path segments.",
          );
        }
        const granted = grants.some(
          (grant) =>
            grant.methods.has(method) && grant.pattern.test(url.pathname),
        );
        if (!granted) {
          return errorResult(
            "CAPABILITY_NOT_GRANTED",
            `${method} ${url.pathname} matches no capability grant for ` +
              "this journey. Mutations are limited to the journey's " +
              "declared http_capabilities; everything else is read-only.",
          );
        }
      }

      const query = args.query;
      if (
        typeof query === "object" &&
        query !== null &&
        !Array.isArray(query)
      ) {
        for (const [key, value] of Object.entries(query)) {
          if (typeof value === "string") {
            url.searchParams.append(key, value);
          }
        }
      }

      const headers: Record<string, string> = {
        ...(await resolveExtraHeaders(headersProvider)),
        Authorization: `Bearer ${await tokenProvider()}`,
      };
      const timeoutSignal = AbortSignal.timeout(requestTimeoutMs);
      const init: RequestInit = {
        method,
        headers,
        signal: deadlineSignal
          ? AbortSignal.any([deadlineSignal, timeoutSignal])
          : timeoutSignal,
      };
      const body = args.body;
      if (body !== undefined && method !== "GET" && method !== "HEAD") {
        headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(body);
      }

      let response: Response;
      try {
        response = await fetch(url.toString(), init);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const token = headers.Authorization;
        return errorResult(
          "REQUEST_FAILED",
          `Request to ${sanitizePath(url.toString())} failed: ` +
            message.split(token).join("[REDACTED]"),
        );
      }

      const rawBody = await response.text();
      const truncated = Buffer.byteLength(rawBody, "utf8") > maxResponseBytes;
      const cappedBody = truncated
        ? rawBody.slice(0, maxResponseBytes)
        : rawBody;

      const contentType = response.headers.get("content-type") ?? "";
      let parsedBody: unknown = cappedBody;
      if (!truncated && contentType.includes("application/json")) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = cappedBody;
        }
      }

      ledger.record(
        {
          method: method as HttpMethod,
          pathOrUrl: url.toString(),
          status: response.status,
          body: parsedBody,
        },
        "http-tool",
      );

      const payload: HttpToolPayload = {
        status: response.status,
        headers: contentType ? { "content-type": contentType } : {},
        body: parsedBody,
      };
      if (truncated) {
        payload.truncated = true;
      }
      return textResult(payload);
    },
  };
}
