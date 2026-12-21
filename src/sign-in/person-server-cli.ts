import * as net from "net";
import * as os from "os";
import { DEFAULT_PORT } from "../shared/constants.js";
import { readWebPort } from "../edge/config.js";
import { webProbeTarget } from "../edge/web-dial.js";
import { cliAuthHeaders } from "./web-secret.js";

export interface ServerAnswer {
  status: number;
  json: Record<string, unknown> | null;
}

export type PersonServer = (
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
) => Promise<ServerAnswer | null>;

const NOT_LISTENING = new Set(["ECONNREFUSED", "EADDRNOTAVAIL"]);

const ANSWER_MS = 60_000;

export interface PersonServerOptions {
  answerMs?: number;
  env?: Record<string, string | undefined>;
  port?: () => number;
  localAddresses?: () => string[];
  fetch?: typeof fetch;
}

function interfaceAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .map((a) => a?.address ?? "")
    .filter(Boolean);
}

function isThisMachine(host: string, local: () => string[]): boolean {
  if (!net.isIP(host)) return false;
  if (host === "::1" || (net.isIPv4(host) && host.startsWith("127.")))
    return true;
  const h = host.toLowerCase();
  return local().some((a) => a.toLowerCase() === h);
}

export function personServerFor(
  stateDir?: string,
  opts: PersonServerOptions = {},
): PersonServer {
  const env = opts.env ?? process.env;
  if (
    (env.JEST_WORKER_ID || env.DEN_TEST_SENTINEL) &&
    env.DEN_PERSON_SERVER !== "on"
  )
    return async () => null;
  return async (method, p, body) => {
    let port: number;
    try {
      port = opts.port ? opts.port() : readWebPort();
    } catch {
      port = DEFAULT_PORT;
    }
    const target = webProbeTarget(env.DEN_BIND_HOST, port);
    if (!isThisMachine(target.host, opts.localAddresses ?? interfaceAddresses))
      throw new Error(
        `DEN_BIND_HOST (${target.host}) is not this machine's address, so the person token isn't sent there; unset it or set it to an address this machine has. Nothing was changed`,
      );
    let r: Response;
    try {
      r = await (opts.fetch ?? fetch)(`http://${target.hostHeader}${p}`, {
        method,
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...cliAuthHeaders(stateDir),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(opts.answerMs ?? ANSWER_MS),
      });
    } catch (e) {
      const code = (e as { cause?: { code?: string } }).cause?.code;
      if (code && NOT_LISTENING.has(code)) return null;
      throw new Error(
        `${p}: the web app didn't answer (${code ?? (e as Error).name}); nothing was changed here`,
      );
    }
    const json = (await r.json().catch(() => null)) as unknown;
    return {
      status: r.status,
      json:
        json && typeof json === "object" && !Array.isArray(json)
          ? (json as Record<string, unknown>)
          : null,
    };
  };
}

export async function throughServer(
  server: PersonServer,
  method: "GET" | "POST" | "PUT" | "DELETE",
  p: string,
  body?: unknown,
): Promise<Record<string, unknown> | null> {
  const r = await server(method, p, body);
  if (r === null) return null;
  if (r.status >= 200 && r.status < 300 && r.json?.ok !== false)
    return r.json ?? {};
  throw Object.assign(
    new Error(
      typeof r.json?.error === "string" && r.json.error
        ? r.json.error
        : `the web app answered ${r.status}`,
    ),
    typeof r.json?.code === "string" ? { code: r.json.code } : {},
    { body: r.json ?? {} },
  );
}
