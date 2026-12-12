import {
  ownerGithubLine,
  recordOwnerGithub,
  type OwnerGithubResult,
} from "../github/owner-github.js";
import { spawn, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { getStateDir } from "../shared/paths.js";
import {
  serviceJobState,
  type ServiceJob,
  type ServiceMode,
} from "../doctor/doctor-where.js";
import {
  agentsKeepRunningAfterLogout,
  readDenConfig,
  readWebServiceConfig,
  type DenConfig,
} from "../shared/den-config.js";
import { readWebPort } from "../edge/config.js";
import { getDistRoot, getEngineRoot } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { notSetLine, readWebUrl } from "../edge/web-url.js";
import { ALWAYS_CAVEAT } from "../shared/launchd-session.js";
import { HOST_JOB_FILE } from "../shared/agents/signin-token.js";
import {
  classifyServerInfo,
  ForeignServerError,
  foreignServerMessage,
  identifyServer,
  ownServer,
  pickAnotherPortHint,
  type OwnServer,
  type ServerIdentity,
} from "../edge/server-identity.js";
import { denWebBase } from "../edge/web-dial.js";
import { connectHost } from "../sessions/client.js";
import { sessionPaths } from "../sessions/paths.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { gapLine, machineGaps } from "../shared/agents/always-on-check.js";
import type { SecretsConfig } from "../secrets/stores/index.js";

export type ServiceRunner = (
  cmd: string,
  args: string[],
  env: Record<string, string>,
) => number;

const SUBCOMMANDS = ["install", "status", "print", "uninstall"] as const;

const SUBCOMMAND_FLAGS: Record<(typeof SUBCOMMANDS)[number], string[]> = {
  install: ["--plan", "--mode"],
  status: [],
  print: [],
  uninstall: [],
};

const defaultRunner: ServiceRunner = (cmd, args, env) =>
  spawnSync(cmd, args, { stdio: "inherit", env: { ...process.env, ...env } })
    .status ?? 1;

export function detachedRunner(
  logFile: string,
  extra: () => NodeJS.ProcessEnv = () => ({}),
): ServiceRunner {
  return (cmd, args, env) => {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const fd = fs.openSync(logFile, "a");
    try {
      const child = spawn(cmd, args, {
        detached: true,
        stdio: ["ignore", fd, fd],
        env: { ...process.env, ...extra(), ...env },
      });
      child.unref();
      return child.pid ? 0 : 1;
    } finally {
      fs.closeSync(fd);
    }
  };
}

export const READY_TIMEOUT_MS = 30_000;

export async function waitForServerInfo(
  url: string,
  timeoutMs: number = READY_TIMEOUT_MS,
  intervalMs = 500,
  own: OwnServer = ownServer(),
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const left = deadline - Date.now();
    if (left <= 0) return false;
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(Math.min(2_000, left)),
      });
      if (res.ok) {
        const body: unknown = JSON.parse(await res.text());
        if (body !== null && typeof body === "object") {
          const id = classifyServerInfo(body, own);
          if (id.kind === "foreign")
            throw new ForeignServerError(Number(new URL(url).port), id.who);
          return true;
        }
      }
    } catch (e) {
      if (e instanceof ForeignServerError) throw e;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export interface ServiceDeps {
  run?: ServiceRunner;
  stateDir?: string;
  job?: (label: string) => ServiceJob | null;
  jobPid?: (job: ServiceJob, label: string) => number | null;
  stopPlain?: (pid: number, port: number) => Promise<boolean>;
  keepRunning?: () => boolean | undefined;
  handOff?: boolean;
  recordOwner?: () => OwnerGithubResult;
  config?: DenConfig;
  distRoot?: string;
  engineRoot?: string;
  home?: string;
  platform?: NodeJS.Platform;
  webPort?: number;
  waitReady?: (
    url: string,
    timeoutMs: number,
    own: OwnServer,
  ) => Promise<boolean>;
  log?: (line: string) => void;
  identify?: (port: number, own: OwnServer) => Promise<ServerIdentity>;
  liveHost?: () => Promise<LiveHost | null>;
  secrets?: () => SecretsConfig;
}

export interface LiveHost {
  pid: number;
  running: number;
}

export async function askLiveHost(
  stateDir: string,
  ms = 3000,
): Promise<LiveHost | null> {
  let timer: NodeJS.Timeout | undefined;
  const ask = (async () => {
    const c = await connectHost(sessionPaths(stateDir).socket);
    try {
      const list = await c.list();
      return { pid: c.hostPid, running: list.filter((x) => !x.exited).length };
    } finally {
      c.close();
    }
  })();
  try {
    return await Promise.race([
      ask,
      new Promise<null>((r) => (timer = setTimeout(() => r(null), ms))),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function strayHostLine(
  live: LiveHost | null,
  servicePid: number | null,
): string {
  if (!live || !live.pid || live.pid === servicePid) return "";
  const n = live.running;
  const what =
    n === 0
      ? "is running nothing"
      : `is running ${n} agent${n === 1 ? "" : "s"} or terminal${n === 1 ? "" : "s"}`;
  return (
    `! A host the service didn't start (pid ${live.pid}) ${what}. ` +
    `The service's host waits until that one ends, and never starts a second one beside it. ` +
    `When this Mac restarts, ${n === 0 ? "the service's host takes over" : "they start again under the service"}.`
  );
}

export function identityLine(port: number, id: ServerIdentity): string {
  switch (id.kind) {
    case "none":
      return `port ${port}: free (nothing listening)`;
    case "unresponsive":
      return `port ${port}: something accepted the connection but did not answer`;
    case "ours":
      return `port ${port}: this distribution's server${id.version ? ` (Den ${id.version})` : ""}${id.pid ? `, pid ${id.pid}` : ""}`;
    case "foreign":
      return `${foreignServerMessage(port, id.who)}; not this distribution's server`;
  }
}

export function hostLabel(label: string): string {
  return `${label.replace(/\.web$/, "")}.sessions`;
}

export function hostExePath(stateDir: string, cli: string): string {
  return path.join(stateDir, "bin", `${cli}-sessions-host`);
}

export function hostJobFile(stateDir: string): string {
  return path.join(stateDir, HOST_JOB_FILE);
}

function modeArg(args: string[]): ServiceMode | undefined {
  let v: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--mode") v = args[i + 1];
    else if (args[i].startsWith("--mode=")) v = args[i].slice(7);
  }
  if (v === undefined) return undefined;
  if (v === "login" || v === "always") return v;
  throw new Error(`service install --mode takes login or always, not "${v}"`);
}

function withoutMode(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--mode") i++;
    else if (!args[i].startsWith("--mode=")) out.push(args[i]);
  }
  return out;
}

function defaultJobPid(job: ServiceJob, label: string): number | null {
  const r = spawnSync("launchctl", ["print", `${job.domain}/${label}`], {
    encoding: "utf-8",
    timeout: 3000,
  });
  if (r.status !== 0) return null;
  const m = /^\s*pid = (\d+)/m.exec(r.stdout ?? "");
  return m ? Number(m[1]) : null;
}

async function defaultStopPlain(pid: number, port: number): Promise<boolean> {
  const { killWebProcess } = await import("../edge/web-command.js");
  killWebProcess(pid, "SIGTERM");
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  void port;
  return false;
}

export function serviceHelp(cli: string): string[] {
  return [
    `${cli} service: run the web UI and the session host as launchd jobs (macOS)`,
    ``,
    `  install [--mode login|always]  install (or refresh) and start them`,
    `  install --plan                 what install would do; writes and loads nothing`,
    `  status                         launchd's view: state, pid, last exit code`,
    `  print                          the web plist it would install; installs nothing`,
    `  uninstall                      stop them and remove their plists`,
    ``,
    `  --mode always  (default for a new install) LaunchDaemons running as you, one sudo:`,
    `                 agents keep running after logout; ${ALWAYS_CAVEAT}`,
    `                 A new install takes login instead when a token is only in the login keychain.`,
    `  --mode login   LaunchAgents in the desktop login: stop at logout, with every agent`,
    `  Without --mode, install follows Settings › Keep agents running after logout`,
    `  (agents.keep_running_after_logout: on is always, off is login); unset, it keeps`,
    `  the mode already installed, and a new install is always.`,
  ];
}

export async function cmdService(
  args: string[],
  deps: ServiceDeps = {},
): Promise<number> {
  if (args[0] === undefined || ["help", "--help", "-h"].includes(args[0])) {
    for (const l of serviceHelp(product().cli))
      (deps.log ?? ((x: string) => console.log(x)))(l);
    return 0;
  }
  const sub = args[0] as (typeof SUBCOMMANDS)[number];
  if (!(SUBCOMMANDS as readonly string[]).includes(sub))
    throw new Error(
      `Unknown service command "${sub}". Use: ${SUBCOMMANDS.join(" | ")} (${product().cli} service help)`,
    );
  const extra = (
    sub === "install"
      ? withoutMode(args.slice(1)).filter((a) => a !== "--no-open")
      : args.slice(1)
  ).filter((a) => !SUBCOMMAND_FLAGS[sub!].includes(a));
  if (extra.length)
    throw new Error(
      `service ${sub}: unknown argument${extra.length > 1 ? "s" : ""} ${extra.join(" ")}` +
        (SUBCOMMAND_FLAGS[sub!].length
          ? ` (takes ${SUBCOMMAND_FLAGS[sub!].join(", ")})`
          : ""),
    );
  const plan = sub === "install" && args.includes("--plan");
  const askedMode = sub === "install" ? modeArg(args) : undefined;
  if (
    sub !== "print" &&
    !plan &&
    (deps.platform ?? process.platform) !== "darwin"
  )
    throw new Error(
      "the web UI service is a launchd LaunchAgent: macOS only (print works anywhere)",
    );
  const distRoot = deps.distRoot ?? getDistRoot();
  const { label, logs } = readWebServiceConfig(
    deps.config ?? readDenConfig(),
    distRoot,
    deps.home ?? os.homedir(),
  );
  const script = path.join(
    deps.engineRoot ?? getEngineRoot(),
    "service",
    "install.sh",
  );
  const home = deps.home ?? os.homedir();
  const jobOf =
    deps.job ??
    ((l: string) => serviceJobState(l, home, process.getuid?.() ?? 0));
  const installed = jobOf(label);
  const keep = (
    deps.keepRunning ??
    (deps.run ? () => undefined : () => agentsKeepRunningAfterLogout())
  )();
  const settingMode: ServiceMode | undefined =
    keep === undefined ? undefined : keep ? "always" : "login";
  const wanted = askedMode ?? settingMode ?? installed?.mode;
  const gaps =
    sub === "install"
      ? machineGaps(
          home,
          distRoot,
          deps.secrets ?? (deps.run ? () => ({}) : undefined),
        )
      : [];
  const mode: ServiceMode = wanted ?? (gaps.length ? "login" : "always");
  const stateDir = deps.stateDir ?? getStateDir();
  const env: Record<string, string> = {
    DEN_ROOT: distRoot,
    DEN_SERVICE_LABEL: label,
    DEN_SERVICE_LOGS: logs,
    ...(sub === "install" || sub === "print"
      ? {
          DEN_SERVICE_MODE: mode,
          DEN_SERVICE_HOST_EXE: hostExePath(stateDir, product().cli),
        }
      : {}),
  };
  const run = deps.run ?? defaultRunner;
  const log = deps.log ?? ((l: string) => console.log(l));
  const port = deps.webPort ?? readWebPort(distRoot);
  const own: OwnServer = { root: distRoot, product: product().name };
  const identify =
    deps.identify ?? ((p: number, o: OwnServer) => identifyServer(p, o));

  const jobPid = deps.jobPid ?? defaultJobPid;
  const sayStrayHost = async () => {
    const hl = hostLabel(label);
    const hostJob = jobOf(hl);
    const line = strayHostLine(
      await (deps.liveHost ?? (() => askLiveHost(stateDir)))(),
      hostJob ? jobPid(hostJob, hl) : null,
    );
    if (line) log(line);
  };
  if (mode === "always" || wanted === undefined)
    for (const g of gaps) log(gapLine(g));
  if (gaps.length && wanted === undefined)
    log(
      `mode login, not always, until those are fixed; then: ${product().cli} service install --mode always`,
    );
  if (plan) {
    const dir =
      mode === "always"
        ? "/Library/LaunchDaemons"
        : path.join(home, "Library", "LaunchAgents");
    log(`service install --plan (read-only: nothing is written or loaded)`);
    log(
      `  mode:    ${mode}${mode === "always" ? ` (LaunchDaemons running as you: agents keep running after logout; one sudo; ${ALWAYS_CAVEAT})` : " (LaunchAgents: stop at logout)"}`,
    );
    log(`  label:   ${label}`);
    log(`  plist:   ${path.join(dir, `${label}.plist`)}`);
    log(
      `  host:    ${hostLabel(label)} on ${hostExePath(stateDir, product().cli)} (grant this path Full Disk Access for protected folders)`,
    );
    log(`  logs:    ${path.join(logs, "web.log")}`);
    log(`  root:    ${distRoot}`);
    log(`  engine:  ${path.dirname(path.dirname(script))}`);
    log(`  url:     ${readWebUrl()?.url ?? notSetLine(product().cli)}`);
    const id = await identify(port, own);
    log(`  server:  ${identityLine(port, id)}`);
    if (
      id.kind === "ours" &&
      id.pid &&
      id.pid !== (installed ? jobPid(installed, label) : null)
    )
      log(
        `           install stops this plain server (pid ${id.pid}) first; the service runs it then`,
      );
    log(`  plists it would write (the web job's, then the host job's):`);
    for (const which of ["print", "print-host"]) {
      const code = run("bash", [script, which], env);
      if (code !== 0) return code;
    }
    if (id.kind === "foreign") {
      log(`✗ install would refuse this port: ${pickAnotherPortHint()}`);
      return 1;
    }
    return 0;
  }

  if (sub === "install" && !deps.handOff) {
    const id = await identify(port, own);
    const pid = id.kind === "ours" ? id.pid : undefined;
    const theJob = installed ? jobPid(installed, label) : null;
    if (pid && pid !== theJob) {
      const stopped = await (deps.stopPlain ?? defaultStopPlain)(pid, port);
      if (!stopped) {
        log(
          `✗ a plain server of this install (pid ${pid}) holds port ${port} and did not stop: ${product().cli} web down, then service install again`,
        );
        return 1;
      }
      log(
        `… stopped the plain server of this install (pid ${pid}) on port ${port}: the service runs it now`,
      );
    }
  }

  if (sub === "install") {
    const rec =
      deps.recordOwner ??
      (deps.run ? () => ({ state: "linked" as const }) : recordOwnerGithub);
    const line = ownerGithubLine(rec(), product().cli);
    if (line) log(line);
    if (mode === "always")
      log(
        `note: --mode always: ${ALWAYS_CAVEAT}. Without one, agents will not be able to sign in after logout: ${product().cli} doctor says whether it is set`,
      );
  }
  const code = run("bash", [script, sub!], {
    ...env,
    ...(sub === "install" ? { DEN_SERVICE_READY_CHECK: "external" } : {}),
  });
  if (sub === "uninstall" && code === 0)
    fs.rmSync(hostJobFile(stateDir), { force: true });
  if (sub === "status") {
    await sayStrayHost();
    const id = await identify(port, own);
    if (id.kind === "foreign") log(`✗ ${identityLine(port, id)}`);
    if (id.kind === "ours" && id.pid && installed) {
      const theJob = jobPid(installed, label);
      if (theJob !== id.pid) {
        log(
          `✗ port ${port} is served by pid ${id.pid}, not the service (${theJob ? `pid ${theJob}` : "not running"}): a plain server of this install holds it. ${product().cli} web down, then ${product().cli} service install`,
        );
        return 1;
      }
    }
    return code;
  }
  if (sub !== "install" || code !== 0) return code;
  try {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    writeFileAtomic(
      hostJobFile(stateDir),
      JSON.stringify({ label: hostLabel(label), mode }) + "\n",
      { mode: 0o600 },
    );
  } catch {
    /* empty */
  }
  if (deps.handOff) {
    log(`… ${label} re-installing (${mode}); ${product().title} restarts`);
    return 0;
  }

  const url = `${denWebBase(port)}/api/server-info`;
  const waitReady =
    deps.waitReady ??
    ((u: string, t: number, o: OwnServer) => waitForServerInfo(u, t, 500, o));
  let ready: boolean;
  try {
    ready = await waitReady(url, READY_TIMEOUT_MS, own);
  } catch (e) {
    if (!(e instanceof ForeignServerError)) throw e;
    log(
      `✗ ${label} installed, but ${foreignServerMessage(e.port, e.who)}, ` +
        `so it cannot serve there: ${pickAnotherPortHint()}`,
    );
    return 1;
  }
  if (ready) {
    const job = jobOf(label);
    const id = await identify(port, own);
    const served = id.kind === "ours" ? id.pid : undefined;
    const theJob = job ? jobPid(job, label) : null;
    if (job && served && theJob !== served) {
      log(
        `✗ ${label} installed, but port ${port} is served by pid ${served}, not the job (${theJob ? `pid ${theJob}` : "not running"}): ${product().cli} web down, then ${product().cli} service install`,
      );
      return 1;
    }
    log(
      `✓ ${label} running (${mode}) at ${readWebUrl()?.url ?? notSetLine(product().cli)} (logs: ${path.join(logs, "web.log")})`,
    );
    await sayStrayHost();
    return 0;
  }
  log(
    `✗ ${label} installed but not answering yet: check ${logs} ` +
      `(${url} gave no JSON within ${READY_TIMEOUT_MS / 1000}s)`,
  );
  return 1;
}
