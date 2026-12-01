import chalk from "chalk";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { CLI_SPAWN_TIMEOUT_MS } from "../shared/constants.js";
import { getDistRoot } from "../shared/paths.js";
import { product } from "../shared/product.js";
import {
  readWebAuthConfig,
  WEB_READY_PROBE_SECONDS,
  WEB_START_WAIT_SECONDS,
  WEB_TOOLS_PROBE_SECONDS,
} from "../sign-in/web-session.js";

export interface OwnServer {
  root: string;
  product: string;
}

export type ServerIdentity =
  | { kind: "none" }
  | {
      kind: "unresponsive";
      why?: "timeout" | "error" | "empty";
      code?: string;
      waitedMs?: number;
    }
  | { kind: "ours"; version?: string; pid?: number }
  | { kind: "foreign"; who: string; failed?: true };

export function webReadyWaits(): {
  probeMs: number;
  startMs: number;
  toolsProbeMs: number;
} {
  try {
    const c = readWebAuthConfig(getDistRoot(), product().configFile);
    return {
      probeMs: c.readyProbeSeconds * 1000,
      startMs: c.startWaitSeconds * 1000,
      toolsProbeMs: c.toolsProbeSeconds * 1000,
    };
  } catch {
    return {
      probeMs: WEB_READY_PROBE_SECONDS * 1000,
      startMs: WEB_START_WAIT_SECONDS * 1000,
      toolsProbeMs: WEB_TOOLS_PROBE_SECONDS * 1000,
    };
  }
}

export function ownServer(): OwnServer {
  return { root: getDistRoot(), product: product().name };
}

function canonical(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function samePath(a: string, b: string): boolean {
  return canonical(a) === canonical(b);
}

export function processCwd(pid: number): string | null {
  const r = spawnSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], {
    encoding: "utf-8",
    timeout: CLI_SPAWN_TIMEOUT_MS,
  });
  if (r.status !== 0 || typeof r.stdout !== "string") return null;
  const line = r.stdout.split(/\r?\n/).find((l) => l.startsWith("n"));
  return line ? line.slice(1) : null;
}

export function classifyServerInfo(
  body: unknown,
  own: OwnServer,
  cwdOf: (pid: number) => string | null = processCwd,
): ServerIdentity {
  if (body === null || typeof body !== "object" || Array.isArray(body))
    return { kind: "foreign", who: "a non-Den server" };
  const info = body as Record<string, unknown>;
  const version = typeof info.version === "string" ? info.version : undefined;
  const prod = typeof info.product === "string" ? info.product : undefined;
  const pid =
    typeof info.pid === "number" && Number.isInteger(info.pid) && info.pid > 0
      ? info.pid
      : undefined;
  const ours = (): ServerIdentity => ({
    kind: "ours",
    ...(version !== undefined ? { version } : {}),
    ...(pid !== undefined ? { pid } : {}),
  });

  if (typeof info.root === "string" && info.root) {
    if (
      samePath(info.root, own.root) &&
      (prod === undefined || prod === own.product)
    )
      return ours();
    return {
      kind: "foreign",
      who: `${prod ?? "another server"} at ${info.root}`,
    };
  }

  if (pid !== undefined) {
    const cwd = cwdOf(pid);
    if (cwd && samePath(cwd, own.root)) return ours();
  }
  if (version === undefined && info.pid === undefined)
    return { kind: "foreign", who: "a non-Den server" };
  return {
    kind: "foreign",
    who: `another server${version ? ` (Den ${version})` : ""}`,
  };
}

export function classifyServerInfoResponse(
  statusCode: number,
  text: string,
  own: OwnServer,
  cwdOf?: (pid: number) => string | null,
): ServerIdentity {
  if (statusCode >= 200 && statusCode < 300 && text.trim() === "")
    return { kind: "unresponsive", why: "empty" };
  if (statusCode < 200 || statusCode >= 300)
    return { kind: "foreign", who: "a non-Den server" };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { kind: "foreign", who: "a non-Den server" };
  }
  return classifyServerInfo(body, own, cwdOf);
}

function markFailed(
  statusCode: number,
  text: string,
  own: OwnServer,
): ServerIdentity {
  const id = classifyServerInfoResponse(statusCode, text, own);
  if (id.kind !== "foreign") return id;
  const ok = statusCode >= 200 && statusCode < 300;
  let json = true;
  try {
    JSON.parse(text);
  } catch {
    json = false;
  }
  return ok && json ? id : { ...id, failed: true };
}

export function identifyServer(
  port: number,
  own: OwnServer = ownServer(),
  timeoutMs: number = webReadyWaits().probeMs,
  host: string = "127.0.0.1",
): Promise<ServerIdentity> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: ServerIdentity): void => {
      if (settled) return;
      settled = true;
      resolve(
        v.kind === "unresponsive" ? { ...v, waitedMs: Date.now() - t0 } : v,
      );
    };
    const failed = (e: NodeJS.ErrnoException): ServerIdentity => ({
      kind: "unresponsive",
      why: "error",
      ...(e.code ? { code: e.code } : {}),
    });
    const req = http.get(
      {
        host,
        port,
        path: "/api/server-info",
        timeout: timeoutMs,
        agent: false,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf-8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.length > 1024 * 1024) {
            req.destroy();
            finish({ kind: "foreign", who: "a non-Den server" });
          }
        });
        res.on("end", () => finish(markFailed(res.statusCode ?? 0, text, own)));
        res.on("error", (e) => finish(failed(e)));
      },
    );
    req.on("timeout", () => {
      finish({ kind: "unresponsive", why: "timeout" });
      req.destroy();
    });
    req.on("error", (e: NodeJS.ErrnoException) =>
      finish(e.code === "ECONNREFUSED" ? { kind: "none" } : failed(e)),
    );
  });
}

export function foreignServerMessage(port: number, who: string): string {
  return `port ${port} is in use by ${who}`;
}

export function pickAnotherPortHint(cli: string = product().cli): string {
  return (
    `pick another port: \`${cli} web up --port <n>\` for once, or set ` +
    `web.port in config/local/user.yml (yours) or ${product().configFile} (the team's)`
  );
}

export class ForeignServerError extends Error {
  constructor(
    readonly port: number,
    readonly who: string,
  ) {
    super(
      `${foreignServerMessage(port, who)}\n  Hint: ${pickAnotherPortHint()}`,
    );
    this.name = "ForeignServerError";
  }
}

export type WebPortOwner = ServerIdentity | { kind: "stale"; pid: number };

export async function refuseForeignServer(
  port: number,
  own: OwnServer = ownServer(),
  isDenServerProcess?: (pid: number, root: string) => boolean,
): Promise<WebPortOwner> {
  const id = await identifyServer(port, own);
  if (id.kind !== "foreign") return id;
  const pid =
    id.failed && isDenServerProcess
      ? staleOwnServerPid(port, own, (p) => isDenServerProcess(p, own.root))
      : undefined;
  if (pid !== undefined) return { kind: "stale", pid };
  throw new ForeignServerError(port, id.who);
}

export function listenerPids(port: number): number[] {
  const r = spawnSync("lsof", [`-tiTCP:${port}`, "-sTCP:LISTEN"], {
    encoding: "utf-8",
    timeout: CLI_SPAWN_TIMEOUT_MS,
  });
  if (typeof r.stdout !== "string") return [];
  return r.stdout
    .split(/\r?\n/)
    .map((l) => Number(l.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

export function staleOwnServerPid(
  port: number,
  own: OwnServer,
  isDenServerProcess: (pid: number) => boolean,
  cwdOf: (pid: number) => string | null = processCwd,
  listeners: (port: number) => number[] = listenerPids,
): number | undefined {
  for (const pid of listeners(port)) {
    const cwd = cwdOf(pid);
    if (cwd && samePath(cwd, own.root) && isDenServerProcess(pid)) return pid;
  }
  return undefined;
}

export async function replaceStaleServer(
  port: number,
  owner: WebPortOwner,
  stop: (port: number, pid?: number) => Promise<boolean>,
): Promise<void> {
  if (owner.kind !== "stale") return;
  const { pid } = owner;
  const { title } = product();
  console.log(
    chalk.yellow(
      `\n  ${title} web on port ${port} (pid ${pid}) is from an older install of this folder and fails its requests.`,
    ),
  );
  console.log(chalk.gray(`  Stopping it to start this version...`));
  if (!(await stop(port, pid)))
    throw new Error(`Could not stop the broken ${title} web on port ${port}.`);
}
