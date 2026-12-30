import * as fs from "fs";
import * as path from "path";
import { sh } from "./exec.js";
import { safeSyncRoutes } from "./live-sync.js";
import { edgeDomains, edgeHttps, routeHost } from "./render.js";
import type { EdgeConfig } from "./types.js";
import { REJECTED_DIR, clearRejected } from "./rejected-routes.js";

export interface ProviderCheckDeps {
  logs: (container: string, sinceIso: string) => string | null;
  wait: (ms: number) => void;
  now: () => number;
  sync?: (
    container: string,
    stateDir: string,
    o?: { requireLabel?: boolean },
  ) => unknown;
}

const realDeps: ProviderCheckDeps = {
  logs: (container, sinceIso) => {
    const r = sh("docker", ["logs", "--since", sinceIso, container]);
    return r.code === 0 ? `${r.out}\n${r.err}` : null;
  },
  wait: (ms) =>
    void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  now: () => Date.now(),
};

const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

const MISSING_CERT = /open (\/etc\/edge\/certs\/[^\s:"]+): no such file/;

export function providerErrorLine(
  log: string,
  file: string,
  text?: string,
): string | null {
  for (const raw of log.split("\n")) {
    const line = raw.replace(COLOUR, "");
    if (!/\b(level=error|ERR)\b/.test(line)) continue;
    if (!/providerName=file|provider=file|file provider/i.test(line)) continue;
    const named = /[\w.-]+\.ya?ml/.exec(line)?.[0];
    if (named && named !== file) continue;
    const cert = MISSING_CERT.exec(line)?.[1];
    if (cert && text !== undefined && !text.includes(cert)) continue;
    return line.trim();
  }
  return null;
}

export class ProviderRejectedError extends Error {
  readonly code = "stack_routes.traefik_error";
  constructor(
    readonly file: string,
    line: string,
  ) {
    super(
      `${file}: the edge (Traefik) could not load this route file, so it was set aside in ${REJECTED_DIR}/ (stack_routes.traefik_error): ${line}`,
    );
  }
}

export type Probe = () => boolean | null;

const HTTP_CODE = /HTTP\/\d(?:\.\d)? (\d{3})/;

function answered(code: string | undefined): boolean {
  return !!code && code !== "404" && code !== "000";
}

type Exec = (
  cmd: string,
  args: string[],
) => { code: number; out: string; err: string };

export function routeLoadedProbe(
  edge: EdgeConfig,
  host: string,
  container: string,
  exec: Exec = sh,
): Probe {
  const secure = edgeHttps(edge);
  const port = secure ? edge.ports?.https : edge.ports?.http;
  if (port)
    return () => {
      const r = exec("curl", [
        "-sk",
        "-m",
        "1",
        "-o",
        "/dev/null",
        "-w",
        "%{http_code}",
        "-H",
        `Host: ${host}`,
        `${secure ? "https" : "http"}://127.0.0.1:${port}/`,
      ]);
      return r.code === 0 && answered(r.out);
    };
  return () => {
    const r = exec("docker", [
      "exec",
      container,
      "wget",
      "-q",
      "-S",
      "--spider",
      ...(secure ? ["--no-check-certificate"] : []),
      "--header",
      `Host: ${host}`,
      `${secure ? "https://127.0.0.1:443" : "http://127.0.0.1:80"}/`,
    ]);
    return answered(HTTP_CODE.exec(`${r.err}\n${r.out}`)?.[1]);
  };
}

export interface RouteWatch {
  stateDir: string;
  container: string;
  file: string;
  probe?: Probe;
  requireLabel?: boolean;
  answeredBefore: boolean;
  at: number;
}

export function beginWatch(
  o: {
    stateDir: string;
    container: string;
    file: string;
    probe?: Probe;
    requireLabel?: boolean;
  },
  now: () => number = realDeps.now,
): RouteWatch {
  const answeredBefore = o.probe?.() === true;
  return { ...o, answeredBefore, at: now() };
}

export function settleWatches(
  watches: RouteWatch[],
  opts: { windowMs?: number } = {},
  deps: ProviderCheckDeps = realDeps,
): ProviderRejectedError[] {
  if (!watches.length) return [];
  const started = deps.now();
  const since = new Date(
    Math.min(started, ...watches.map((w) => w.at)) - 1000,
  ).toISOString();
  const until = started + (opts.windowMs ?? 3000);
  const pending = new Set(watches);
  const errors: ProviderRejectedError[] = [];
  for (;;) {
    for (const w of [...pending]) {
      const log = deps.logs(w.container, since);
      if (log === null) {
        pending.delete(w);
        continue;
      }
      const written = path.join(w.stateDir, "dynamic", w.file);
      const text = fs.existsSync(written)
        ? fs.readFileSync(written, "utf-8")
        : undefined;
      const line = providerErrorLine(log, w.file, text);
      if (line) {
        const to = path.join(w.stateDir, REJECTED_DIR);
        fs.mkdirSync(to, { recursive: true });
        fs.renameSync(written, path.join(to, w.file));
        (deps.sync ?? safeSyncRoutes)(w.container, w.stateDir, {
          requireLabel: w.requireLabel,
        });
        errors.push(new ProviderRejectedError(w.file, line));
        pending.delete(w);
      } else if (!w.answeredBefore && w.probe?.() === true) pending.delete(w);
    }
    if (!pending.size || deps.now() >= until) break;
    deps.wait(250);
  }
  for (const w of watches)
    if (!errors.some((e) => e.file === w.file))
      clearRejected(w.stateDir, w.file);
  return errors;
}

export function beginRouteWatch(
  edge: EdgeConfig,
  container: string,
  file: string,
  route: string,
): RouteWatch {
  return beginWatch({
    stateDir: edge.stateDir,
    container,
    file,
    requireLabel: edge.managed === false,
    probe: routeLoadedProbe(
      edge,
      routeHost(route, edgeDomains(edge)[0]),
      container,
    ),
  });
}
