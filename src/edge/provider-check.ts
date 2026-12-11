import * as fs from "fs";
import * as path from "path";
import { sh } from "./exec.js";
import { edgeHttps } from "./render.js";
import type { EdgeConfig } from "./types.js";
import { REJECTED_DIR } from "./rejected-routes.js";

export interface ProviderCheckDeps {
  logs: (container: string, sinceIso: string) => string | null;
  wait: (ms: number) => void;
  now: () => number;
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

export function providerErrorLine(log: string, file: string): string | null {
  for (const line of log.split("\n")) {
    if (!/\b(level=error|ERR)\b/.test(line)) continue;
    if (!/providerName=file|provider=file|file provider/i.test(line)) continue;
    const named = /[\w.-]+\.ya?ml/.exec(line)?.[0];
    if (named && named !== file) continue;
    return line.trim();
  }
  return null;
}

export class ProviderRejectedError extends Error {
  readonly code = "stack_routes.traefik_error";
  constructor(file: string, line: string) {
    super(
      `${file}: the edge (Traefik) could not load this route file, so it was set aside in ${REJECTED_DIR}/ (stack_routes.traefik_error): ${line}`,
    );
  }
}

export function routeLoadedProbe(
  edge: EdgeConfig,
  host: string,
): () => boolean | null {
  const secure = edgeHttps(edge);
  const port = secure ? edge.ports?.https : edge.ports?.http;
  if (!port) return () => null;
  return () => {
    const r = sh("curl", [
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
    return r.code === 0 && r.out !== "404" && r.out !== "000";
  };
}

export function checkWrittenRouteFile(
  o: {
    stateDir: string;
    container: string;
    file: string;
    windowMs?: number;
    loaded?: () => boolean | null;
  },
  deps: ProviderCheckDeps = realDeps,
): void {
  const started = deps.now();
  const since = new Date(started - 1000).toISOString();
  const until = started + (o.windowMs ?? 3000);
  for (;;) {
    const log = deps.logs(o.container, since);
    if (log === null) return;
    const line = providerErrorLine(log, o.file);
    if (line) {
      const to = path.join(o.stateDir, REJECTED_DIR);
      fs.mkdirSync(to, { recursive: true });
      fs.renameSync(
        path.join(o.stateDir, "dynamic", o.file),
        path.join(to, o.file),
      );
      throw new ProviderRejectedError(o.file, line);
    }
    if (o.loaded?.() === true) return;
    if (deps.now() >= until) return;
    deps.wait(250);
  }
}
