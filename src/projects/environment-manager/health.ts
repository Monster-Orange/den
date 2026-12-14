import { rollupRepo, type RepoRollup } from "../../doctor/rollup.js";
import { repoHasRuntime } from "../repo-kind.js";
import * as https from "https";
import * as tls from "tls";
import { readStackEdge } from "../../edge/config.js";
import {
  composeHealth,
  composeHealthTarget,
  containerHealth,
  type ComposeHealthTarget,
  type ComposeVerdict,
  type ContainerHealthTarget,
} from "../stacks/compose-health.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as dns from "dns";
import { spawn } from "child_process";
import { commandEnv } from "../../shared/process/login-env.js";
import { testResolveLookup } from "../../test-installs/test-resolve.js";
import {
  HEALTH_CHECK_TIMEOUT_MS,
  HOSTED_HEALTH_CHECK_TIMEOUT_MS,
  CLI_SPAWN_TIMEOUT_MS,
} from "../../shared/constants.js";
import { readManifest } from "../manifest/read-manifest.js";
import {
  expectMatches,
  resolveHealthCheck,
  type Expect,
  type Placement,
} from "../manifest/placement.js";
import { readCatalog } from "./catalog.js";
import {
  getActiveWorkspace,
  getFocusedWorkspaceName,
  listWorkspaceServices,
  readManifestAnyBranch,
} from "./workspaces.js";
import type {
  ResolvedService,
  ServiceCatalog,
  ServiceHealthConfig,
  WorkspaceConfig,
} from "../../shared/types/index.js";
import type { Environment } from "../../shared/types/index.js";

import { product } from "../../shared/product.js";
import { withCommandOp } from "../../secrets/command-op.js";
export interface PingResult {
  ok: boolean | null;
  pending?: boolean;
  status?: number;
  error?: string;
  redirect?: string;
}

export interface ServiceHealthResult {
  address: string;
  repoName: string;
  subsystem: string;
  repoPath: string;
  mode: "dev-managed" | "managed";
  branch: string | null;
  health: "ok" | "error" | "unknown" | "pending";
  healthDetail?: string;
  runs?: Placement["runs"];
  target?: Placement["target"];
  rollup?: RepoRollup;
  workspaces?: string[];
}

const DNS_TIMEOUT_MS = 1_500;
const LOCAL_RESOLVER = "127.0.0.1";

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

let _bareResolver: dns.Resolver | null = null;
let _systemResolver: dns.Resolver | null = null;

function resolverFor(hostname: string): dns.Resolver {
  if (!hostname.includes(".")) {
    if (!_bareResolver) {
      _bareResolver = new dns.Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
      _bareResolver.setServers([LOCAL_RESOLVER]);
    }
    return _bareResolver;
  }
  if (!_systemResolver) {
    _systemResolver = new dns.Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
  }
  return _systemResolver;
}

let _resolveHost: (hostname: string) => Promise<string | null> =
  resolveHostViaCares;
export function __setResolveHostForTests(
  fn: ((hostname: string) => Promise<string | null>) | null,
): void {
  _resolveHost = fn ?? resolveHostViaCares;
}

function resolveHostViaCares(hostname: string): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: string | null): void => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    const guard = setTimeout(() => done(null), DNS_TIMEOUT_MS + 250);
    try {
      resolverFor(hostname).resolve4(hostname, (err, addrs) => {
        clearTimeout(guard);
        done(err || !addrs || addrs.length === 0 ? null : addrs[0]);
      });
    } catch {
      clearTimeout(guard);
      done(null);
    }
  });
}

async function resolveName(host: string): Promise<string | null> {
  const mapped = testResolveLookup(host);
  if (mapped) return mapped;
  if (host === "localhost" || host.endsWith(".localhost")) return "127.0.0.1";
  return _resolveHost(host);
}

let _extraCa: string[] | null = null;
function extraCa(): string[] {
  if (_extraCa) return _extraCa;
  _extraCa = [];
  try {
    const cfg = readStackEdge();
    const pems = [path.join(cfg.stateDir, "ca", "rootCA.pem")];
    const ca = cfg.tls.strategy === "none" ? null : cfg.tls.ca;
    if (ca) pems.push(path.join(ca, "rootCA.pem"));
    for (const pem of pems)
      if (fs.existsSync(pem)) _extraCa.push(fs.readFileSync(pem, "utf-8"));
  } catch {
    /* empty */
  }
  return _extraCa;
}
export function __setExtraCaForTests(pems: string[] | null): void {
  _extraCa = pems;
}

export function prewarmHealthTls(): void {
  trustContext();
}

let _trust: {
  ca: string[];
  context: tls.SecureContext;
  agent: https.Agent;
} | null = null;
function trustContext(): { context: tls.SecureContext; agent: https.Agent } {
  const extra = extraCa();
  if (_trust?.ca !== extra) {
    _trust?.agent.destroy();
    _trust = {
      ca: extra,
      context: tls.createSecureContext({
        ca: [...tls.rootCertificates, ...extra],
      }),
      agent: new https.Agent({ keepAlive: false }),
    };
  }
  return _trust;
}

const EDGE_NO_ROUTE_BODY = "404 page not found";

function statusOk(status: number, body404?: string): boolean {
  if (status === 404 && body404?.trim() === EDGE_NO_ROUTE_BODY) return false;
  return status < 300 || (status >= 400 && status < 500);
}

export function isRedirect(status: number | undefined): boolean {
  return status !== undefined && status >= 300 && status < 400;
}

export function redirectTarget(
  location: string | null | undefined,
  from: string,
): string {
  if (!location) return "(no Location header)";
  try {
    const to = new URL(location, from);
    const base = new URL(from);
    return to.origin === base.origin
      ? to.pathname
      : `${to.origin}${to.pathname}`;
  } catch {
    return "(unreadable Location header)";
  }
}

function redirectResult(
  status: number,
  location: string | null | undefined,
  from: string,
): PingResult {
  return { ok: null, status, redirect: redirectTarget(location, from) };
}

function statusResult(status: number, body404?: string): PingResult {
  const ok = statusOk(status, body404);
  return ok || status !== 404
    ? { ok, status }
    : { ok, status, error: "no route (edge 404)" };
}

async function pingHttps(parsed: URL, timeoutMs: number): Promise<PingResult> {
  const host = parsed.hostname;
  let ip = host;
  if (!isIpLiteral(host)) {
    const r = await resolveName(host);
    if (!r) return { ok: false, error: "dns" };
    ip = r;
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: PingResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const req = https.request(
      parsed,
      {
        method: "GET",
        servername: isIpLiteral(host) ? undefined : host,
        ...({ secureContext: trustContext().context } as https.RequestOptions),
        agent: trustContext().agent,
        lookup: (_h, opts, cb) => {
          if ((opts as { all?: boolean }).all)
            (
              cb as unknown as (
                e: null,
                a: { address: string; family: number }[],
              ) => void
            )(null, [{ address: ip, family: ip.includes(":") ? 6 : 4 }]);
          else cb(null, ip, ip.includes(":") ? 6 : 4);
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (isRedirect(status)) {
          res.resume();
          const loc = res.headers.location;
          done(redirectResult(status, loc, parsed.toString()));
          return;
        }
        if (status !== 404) {
          res.resume();
          done({ ok: statusOk(status), status });
          return;
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => {
          if (body.length < 64) body += c;
          if (body.length >= 64) res.destroy();
        });
        const finish = () => done(statusResult(status, body));
        res.on("end", finish);
        res.on("close", finish);
        res.on("error", finish);
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      done({ ok: false, error: "timeout" });
    }, timeoutMs);
    req.on("error", (e) =>
      done({ ok: false, error: e.message || "unreachable" }),
    );
    req.end();
  });
}

async function pingOnce(
  url: string,
  timeoutMs: number = HEALTH_CHECK_TIMEOUT_MS,
): Promise<PingResult> {
  let target = url;
  let hostHeader: string | undefined;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    if (parsed.protocol === "https:") return await pingHttps(parsed, timeoutMs);
    if (host !== "localhost" && !isIpLiteral(host)) {
      const ip = await resolveName(host);
      if (!ip) return { ok: false, error: "dns" };
      hostHeader = parsed.host;
      parsed.hostname = ip;
      target = parsed.toString();
    }
  } catch {
    /* empty */
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(target, {
      signal: controller.signal,
      redirect: "manual",
      ...(hostHeader ? { headers: { Host: hostHeader } } : {}),
    });
    clearTimeout(timer);
    if (isRedirect(res.status)) {
      void res.body?.cancel().catch(() => {});
      return redirectResult(res.status, res.headers?.get("location"), url);
    }
    if (res.status === 404) {
      let body = "";
      try {
        body = (await res.text()).slice(0, 64);
      } catch {
        /* empty */
      }
      return statusResult(res.status, body);
    }
    void res.body?.cancel().catch(() => {});
    return { ok: statusOk(res.status), status: res.status };
  } catch (e: unknown) {
    clearTimeout(timer);
    const err = e as Error;
    return {
      ok: false,
      error:
        err.name === "AbortError" ? "timeout" : err.message || "unreachable",
    };
  }
}

const LOCALHOST_FALLBACK_TIMEOUT_MS = 1_500;

export async function pingHttp(
  url: string,
  timeoutMs: number = HEALTH_CHECK_TIMEOUT_MS,
  expect?: Expect,
): Promise<PingResult> {
  if (expect !== undefined) {
    const r = await pingOnce(url, timeoutMs);
    if (r.status === undefined) return r;
    if (expectMatches(r.status, expect)) return { ok: true, status: r.status };
    if (r.redirect !== undefined) return r;
    return { ok: false, status: r.status };
  }
  const result = await pingOnce(url, timeoutMs);
  if (result.ok === false) {
    try {
      const parsed = new URL(url);
      const explicitPort = parsed.port !== "" && parsed.port !== "80";
      if (
        explicitPort &&
        parsed.hostname !== "localhost" &&
        !parsed.hostname.includes(".")
      ) {
        parsed.hostname = "127.0.0.1";
        const fb = await pingOnce(
          parsed.toString(),
          LOCALHOST_FALLBACK_TIMEOUT_MS,
        );
        if (fb.ok && fb.status !== undefined && fb.status >= 400) {
          return {
            ok: false,
            status: fb.status,
            error: "fallback got non-2xx",
          };
        }
        return fb;
      }
    } catch {
      /* empty */
    }
  }
  return result;
}

export async function pingShell(
  cmd: string,
  extraEnv: Record<string, string> = {},
  cwd?: string,
  opts: {
    timeoutMs?: number;
  } = {},
): Promise<PingResult> {
  const release = await shellSlots.acquire();
  try {
    return await runShellCheck(cmd, extraEnv, cwd, opts);
  } finally {
    release();
  }
}

class Slots {
  private free: number;
  private waiting: (() => void)[] = [];
  constructor(readonly size: number) {
    this.free = size;
  }
  async acquire(): Promise<() => void> {
    if (this.free > 0) this.free--;
    else await new Promise<void>((r) => this.waiting.push(r));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) next();
      else this.free++;
    };
  }
}

export const SHELL_CHECK_CONCURRENCY = Math.max(
  2,
  Math.floor(os.cpus().length / 2),
);
const shellSlots = new Slots(SHELL_CHECK_CONCURRENCY);

function runShellCheck(
  cmd: string,
  extraEnv: Record<string, string>,
  cwd: string | undefined,
  opts: { timeoutMs?: number },
): Promise<PingResult> {
  const budget = opts.timeoutMs ?? CLI_SPAWN_TIMEOUT_MS;
  return new Promise((resolve) => {
    let settled = false;
    const settle = (r: PingResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(guard);
      resolve(r);
    };
    const noAnswer = (): PingResult => ({
      ok: null,
      pending: true,
      error: `no answer within ${Math.round(budget / 1000)}s`,
    });
    let proc: ReturnType<typeof spawn>;
    try {
      proc = spawn(cmd, [], {
        shell: true,
        env: withCommandOp({
          ...commandEnv(process.env, { person: false }),
          ...extraEnv,
        }),
        cwd,
        stdio: "ignore",
      });
    } catch (err) {
      resolve({ ok: null, error: (err as Error).message });
      return;
    }
    const timer = setTimeout(() => {
      settle(noAnswer());
      proc.kill("SIGTERM");
    }, budget);
    const guard = setTimeout(() => settle(noAnswer()), budget + 1_000);
    proc.on("exit", (code, signal) => {
      if (code === 0) return settle({ ok: true });
      if (code === null)
        return settle({ ...noAnswer(), error: `killed (${signal})` });
      settle({ ok: false, error: `exit ${code}` });
    });
    proc.on("error", (err) => settle({ ok: null, error: err.message }));
  });
}

export function timedOut(r: PingResult): boolean {
  return r.pending === true || (r.ok === false && r.error === "timeout");
}

function timeoutVerdict(r: PingResult, repeated: boolean): PingResult {
  const error = r.error ?? "timeout";
  return repeated
    ? { ok: false, error: `${error} (twice in a row)` }
    : { ok: null, pending: true, error };
}

export class TimeoutStreaks {
  private streak = new Map<string, number>();
  judge(key: string, r: PingResult): PingResult {
    if (!timedOut(r)) {
      this.streak.delete(key);
      return r;
    }
    const n = (this.streak.get(key) ?? 0) + 1;
    this.streak.set(key, n);
    return timeoutVerdict(r, n >= 2);
  }
}

export async function pingTwiceOnTimeout(
  probe: () => Promise<PingResult>,
): Promise<PingResult> {
  const first = await probe();
  if (!timedOut(first)) return first;
  const second = await probe();
  return timedOut(second) ? timeoutVerdict(second, true) : second;
}

export async function pingShellCheck(
  cmd: string,
  extraEnv: Record<string, string>,
  cwd: string | undefined,
  compose: ComposeHealthTarget | null,
): Promise<PingResult> {
  if (!compose || cmd !== compose.cmd) return pingShell(cmd, extraEnv, cwd);
  return verdictPing(await composeHealth(compose));
}

function verdictPing(v: ComposeVerdict): PingResult {
  if (v.ok === true) return { ok: true };
  if (v.ok === false) return { ok: false, error: v.detail };
  return { ok: null, error: v.detail, ...(v.pending ? { pending: true } : {}) };
}

export async function pingContainerCheck(
  target: ContainerHealthTarget,
): Promise<PingResult> {
  return verdictPing(await containerHealth(target));
}

export function containerTarget(
  h: Extract<ServiceHealthConfig, { type: "container" }>,
): ContainerHealthTarget {
  return h.container_name !== undefined
    ? { container_name: h.container_name }
    : { project: h.project, service: h.service };
}

export function isRedirectDetail(detail: string | undefined): boolean {
  return /^redirect \d{3} → /.test(detail ?? "");
}

export function healthState(r: PingResult): ServiceHealthResult["health"] {
  if (r.ok === null && r.redirect !== undefined) return "unknown";
  return r.ok === true ? "ok" : r.ok === false ? "error" : "pending";
}

export async function checkServiceHealth(
  resolved: ResolvedService,
  env: Environment = "local",
): Promise<ServiceHealthResult> {
  const base: ServiceHealthResult = {
    address: resolved.address,
    repoName: resolved.repoName,
    subsystem: resolved.subsystem,
    repoPath: resolved.repoPath,
    mode: resolved.mode,
    branch: resolved.branch,
    health: "unknown",
  };

  if (!fs.existsSync(resolved.repoPath)) {
    return {
      ...base,
      health: "error",
      healthDetail: `repo path does not exist — run ${product().cli} setup`,
    };
  }

  const manifest = readManifest(resolved.repoPath);
  if (!manifest) {
    return {
      ...base,
      health: "unknown",
      healthDetail: `no ${product().manifestYml}`,
    };
  }

  const focused = getFocusedWorkspaceName();
  const compose =
    env === "local" && focused
      ? composeHealthTarget(
          manifest,
          resolved.subsystem,
          resolved.repoName,
          focused,
        )
      : null;
  const plan = resolveHealthCheck(
    manifest,
    resolved.subsystem,
    env,
    compose?.cmd ?? null,
  );
  const placed: Pick<ServiceHealthResult, "runs" | "target"> = {
    runs: plan.placement.runs,
    target: plan.placement.target,
  };
  const healthCfg = plan.check;
  if (!healthCfg) {
    if (plan.placement.runs === "remote")
      return {
        ...base,
        ...placed,
        health: "unknown",
        healthDetail: "no health check configured",
      };
    const serviceKeys = Object.keys(manifest.services ?? {});
    const isPrimary = manifest.entrypoint
      ? resolved.subsystem === manifest.entrypoint
      : serviceKeys.length === 1;
    if (env === "local" && isPrimary) {
      const conventional = `http://${resolved.repoName}/healthz`;
      const probe = await pingHttp(conventional);
      if (probe.ok && probe.status !== undefined && probe.status < 300) {
        return {
          ...base,
          ...placed,
          health: "ok",
          healthDetail: `conventional ${conventional}`,
        };
      }
    }
    return {
      ...base,
      ...placed,
      health: "unknown",
      healthDetail: "no health check configured",
    };
  }

  const result = await pingTwiceOnTimeout(() =>
    healthCfg.type === "shell"
      ? pingShellCheck(healthCfg.cmd, {}, resolved.repoPath, compose)
      : healthCfg.type === "container"
        ? pingContainerCheck(containerTarget(healthCfg))
        : pingHttp(
            healthCfg.url,
            env === "local" && plan.placement.runs !== "remote"
              ? HEALTH_CHECK_TIMEOUT_MS
              : HOSTED_HEALTH_CHECK_TIMEOUT_MS,
            plan.expect,
          ),
  );

  return {
    ...base,
    ...placed,
    health: healthState(result),
    healthDetail:
      (result.redirect !== undefined
        ? `redirect ${result.status} → ${result.redirect}`
        : undefined) ??
      result.error ??
      (!result.ok && result.status !== undefined
        ? `http ${result.status}`
        : undefined),
  };
}

export async function checkCatalogHealth(
  catalog: ServiceCatalog = readCatalog(),
  env: Environment = "local",
  workspaces?: { name: string; config: WorkspaceConfig }[],
): Promise<ServiceHealthResult[]> {
  const ws = getActiveWorkspace();
  const list = workspaces ?? (ws ? [ws] : []);
  const byAddress = new Map<string, ResolvedService>();
  const owners = new Map<string, string[]>();
  for (const w of list)
    for (const r of listWorkspaceServices(w.config, catalog, w.name)) {
      if (!repoHasRuntime(r.repoPath)) continue;
      if (!byAddress.has(r.address)) byAddress.set(r.address, r);
      const o = owners.get(r.address) ?? [];
      if (!o.includes(w.name)) owners.set(r.address, [...o, w.name]);
    }

  return Promise.all(
    [...byAddress.values()].map(async (r) => {
      const h = await checkServiceHealth(r, env);
      return workspaces ? { ...h, workspaces: owners.get(r.address) } : h;
    }),
  );
}

export function rollupRepoHealth(
  results: ServiceHealthResult[],
  getEntrypoint: (repoName: string, repoPath: string) => string | undefined = (
    repoName,
    repoPath,
  ) => readManifestAnyBranch(repoName, repoPath)?.entrypoint ?? undefined,
): ServiceHealthResult[] {
  const groups = new Map<string, ServiceHealthResult[]>();
  for (const r of results) {
    const g = groups.get(r.repoName);
    if (g) g.push(r);
    else groups.set(r.repoName, [r]);
  }

  const out: ServiceHealthResult[] = [];
  for (const [repoName, rows] of groups) {
    const entrypoint =
      rows.length > 1 ? getEntrypoint(repoName, rows[0].repoPath) : undefined;
    const rollup = rollupRepo(
      repoName,
      rows.map((r) => ({
        service: r.subsystem,
        ok: r.health === "ok" ? true : r.health === "error" ? false : null,
        isEntrypoint: !!entrypoint && r.subsystem === entrypoint,
        redirect: isRedirectDetail(r.healthDetail),
      })),
    );
    const lead =
      rows.find((r) => r.subsystem === rollup.entry) ??
      rows.find((r) => r.health === "error") ??
      rows[0];
    out.push({
      ...lead,
      address: rows.length > 1 ? repoName : lead.address,
      health:
        rollup.state === "ok"
          ? "ok"
          : rollup.state === "unknown"
            ? "unknown"
            : "error",
      rollup,
    });
    if (rows.length > 1)
      out.push(...rows.filter((r) => r !== lead && r.runs === "remote"));
  }
  return out;
}

export function sortByRepoOrder(
  results: ServiceHealthResult[],
  order: string[],
): ServiceHealthResult[] {
  const rank = new Map(order.map((repo, i) => [repo, i]));
  return results
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const ra = rank.get(a.r.repoName) ?? Number.POSITIVE_INFINITY;
      const rb = rank.get(b.r.repoName) ?? Number.POSITIVE_INFINITY;
      return ra - rb || a.i - b.i;
    })
    .map((x) => x.r);
}
