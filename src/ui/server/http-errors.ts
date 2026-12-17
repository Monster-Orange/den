import { randomBytes } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { PLUGIN_FILE, PLUGIN_ID } from "../../page-kit/plugins/manifest.js";
import { PLUGINS_DIR, readLock } from "../../page-kit/plugins/store.js";
import type { SigninMethods } from "../../sign-in/signin-methods.js";
import { readUserConfig } from "../../shared/den-config.js";
import { helpFor, helpLangOf, type HelpLang } from "./known-refusals.js";

export function newRequestId(): string {
  return randomBytes(4).toString("hex");
}

export function codeForStatus(status: number): string {
  const codes: Record<number, string> = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    408: "timeout",
    409: "conflict",
    410: "gone",
    413: "too_large",
    415: "unsupported_media_type",
    422: "invalid",
    423: "locked",
    429: "rate_limited",
    500: "internal",
    501: "not_implemented",
    502: "bad_gateway",
    503: "unavailable",
    504: "timeout",
  };
  return codes[status] ?? (status >= 500 ? "internal" : `http_${status}`);
}

export interface ApiErrorBody {
  ok: false;
  error: string;
  code: string;
  requestId: string;
  [field: string]: unknown;
}

export function apiErrorBody(
  status: number,
  raw: string,
  requestId: string,
  lang: HelpLang = "en",
): ApiErrorBody {
  const fallback = http.STATUS_CODES[status] ?? `HTTP ${status}`;
  let obj: Record<string, unknown> | null = null;
  const text = raw.trim();
  if (text.startsWith("{")) {
    try {
      const v = JSON.parse(text) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v))
        obj = v as Record<string, unknown>;
    } catch {
      /* empty */
    }
  }
  if (obj) {
    const error =
      typeof obj.error === "string" && obj.error
        ? obj.error
        : typeof obj.message === "string" && obj.message
          ? obj.message
          : fallback;
    const code =
      typeof obj.code === "string" && obj.code
        ? obj.code
        : codeForStatus(status);
    const { help: _claimed, ...rest } = obj;
    const help = helpFor(code, { ...rest, error }, lang);
    return {
      ...rest,
      ok: false,
      error,
      code,
      requestId,
      ...(help ? { help } : {}),
    };
  }
  return {
    ok: false,
    error: text || fallback,
    code: codeForStatus(status),
    requestId,
  };
}

function storedLanguage(): unknown {
  try {
    return readUserConfig().language;
  } catch {
    return undefined;
  }
}

export function jsonApiErrors(
  res: http.ServerResponse,
  requestId: string,
  chosenLanguage: () => unknown = storedLanguage,
): void {
  const origWriteHead = res.writeHead.bind(res) as (
    ...a: unknown[]
  ) => http.ServerResponse;
  const origWrite = res.write.bind(res) as (...a: unknown[]) => boolean;
  const origEnd = res.end.bind(res) as (...a: unknown[]) => http.ServerResponse;
  let held: { status: number; headers: http.OutgoingHttpHeaders } | null = null;
  const chunks: Buffer[] = [];
  const isError = (s: number): boolean => s >= 400;

  const hold = (status: number, headers: unknown): void => {
    const h: http.OutgoingHttpHeaders = {};
    if (Array.isArray(headers)) {
      for (let i = 0; i + 1 < headers.length; i += 2)
        h[String(headers[i]).toLowerCase()] = headers[i + 1] as string;
    } else if (headers && typeof headers === "object") {
      for (const [k, v] of Object.entries(headers))
        h[k.toLowerCase()] = v as string;
    }
    held = { status, headers: h };
  };

  (res as unknown as { writeHead: unknown }).writeHead = (
    status: number,
    ...rest: unknown[]
  ) => {
    if (!isError(status)) return origWriteHead(status, ...rest);
    const headers =
      typeof rest[0] === "string" ? rest[1] : (rest[0] as unknown);
    hold(status, headers);
    return res;
  };
  (res as unknown as { write: unknown }).write = (
    chunk: unknown,
    ...rest: unknown[]
  ) => {
    if (!held && !res.headersSent && isError(res.statusCode))
      hold(res.statusCode, {});
    if (!held) return origWrite(chunk, ...rest);
    if (chunk != null && typeof chunk !== "function")
      chunks.push(
        Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf-8"),
      );
    return true;
  };
  (res as unknown as { end: unknown }).end = (...args: unknown[]) => {
    if (!held && !res.headersSent && isError(res.statusCode))
      hold(res.statusCode, {});
    if (!held) return origEnd(...args);
    const chunk = args[0];
    if (chunk != null && typeof chunk !== "function")
      chunks.push(
        Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf-8"),
      );
    const h = held as { status: number; headers: http.OutgoingHttpHeaders };
    held = null;
    const body = JSON.stringify(
      apiErrorBody(
        h.status,
        Buffer.concat(chunks).toString("utf-8"),
        requestId,
        helpLangOf(chosenLanguage()),
      ),
    );
    const headers: http.OutgoingHttpHeaders = { ...h.headers };
    delete headers["content-length"];
    headers["content-type"] = "application/json";
    headers["cache-control"] = "no-store";
    origWriteHead(h.status, headers);
    return origEnd(body);
  };
}

export function wantsHtmlPage(
  req: http.IncomingMessage,
  pathname: string,
): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  return String(req.headers.accept ?? "").includes("text/html");
}

export function routeTemplate(pathname: string): string {
  return (
    pathname
      .split("/")
      .map((seg) =>
        /^\d+$/.test(seg) ||
        /^[0-9a-f]{12,}$/i.test(seg) ||
        /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(seg)
          ? ":id"
          : seg,
      )
      .join("/") || "/"
  );
}

export interface PluginRoute {
  id: string;
  name: string | null;
  installed: boolean;
  locked: boolean;
}

export function pluginForPath(
  pathname: string,
  distRoot: string,
): PluginRoute | null {
  const m = pathname.match(/^\/plugins\/([^/]+)(?:\/|$)/);
  if (!m || !PLUGIN_ID.test(m[1])) return null;
  const id = m[1];
  const dir = path.join(distRoot, PLUGINS_DIR, id);
  let name: string | null = null;
  let installed = false;
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(dir, PLUGIN_FILE), "utf-8"),
    ) as { name?: unknown };
    installed = true;
    if (typeof manifest.name === "string") name = manifest.name;
  } catch {
    installed = fs.existsSync(path.join(dir, "den-theme.json"));
  }
  let locked = false;
  try {
    locked = Object.prototype.hasOwnProperty.call(readLock(distRoot), id);
  } catch {
    /* empty */
  }
  return { id, name, installed, locked };
}

export interface ErrorPageData {
  status: 400 | 401 | 403 | 404 | 421 | 422 | 500 | 503;
  code?: string;
  path?: string;
  message?: string;
  issues?: Array<{ file: string; key: string; message: string }>;
  cli?: string;
  method?: string;
  route?: string;
  requestId: string;
  time: string;
  version: string | null;
  plugin?: PluginRoute | null;
  link?: {
    reason: "project" | "agent" | "context_scheme" | "context_long";
    project: string;
    agent: string;
    max?: number;
  };
  engine?: { loaded: string | null; onDisk: string | null; message: string };
  signin?: {
    scope: "terminal" | "agents" | "den";
    name: string;
    cmd: string;
    local?: boolean;
    up?: string;
    machine: string;
    ssh: {
      target: string;
      user: string;
      name: boolean;
      login: string;
      connect?: string;
    };
    localhost?: string;
    expired?: boolean;
    confirm?: boolean;
    github?: {
      state: "ready" | "claim" | "no_client_id" | "no_owner";
      owner: string;
      ownerLogin?: string;
      learnMore: string;
      message?: string;
      org?: string;
      ownerGithub?: string;
      attest?: string;
    };
    methods?: SigninMethods;
  };
}

export function fillErrorPage(html: string, data: ErrorPageData): string {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return html.replace("@@DEN_ERROR@@", () => json);
}
