import { accessPaths, edgeAccessWarnings } from "./access-sweep.js";
import * as fs from "fs";
import * as path from "path";
import * as tls from "tls";
import { certNames, edgeDomains, edgeNames, routeUrl } from "./render.js";
import {
  includedRouters,
  stackRouters,
  type IncludedRouters,
} from "./included.js";
import { listRejectedRoutes, type SetAside } from "./rejected-routes.js";
import { caTrusted, containerState } from "./runtime.js";
import { caDir } from "./tls.js";
import type { EdgeConfig, EdgePorts } from "./types.js";

export interface EdgeStatus {
  org: string;
  container: string;
  state: string;
  up: boolean;
  ports: EdgePorts | null;
  network: string;
  domains: string[];
  routes: { name: string; url: string; upstream: string }[];
  certNames: string[];
  certIssuedByDen: boolean;
  certIssued: boolean;
  https: EdgeHttps;
  deprecated: { certIssued: string };
  caTrusted: boolean | null;
  tls: {
    strategy: EdgeConfig["tls"]["strategy"];
    implicit: boolean;
    from: EdgeConfig["tlsFrom"];
    ca: string | null;
  };
  included: IncludedRouters["routers"];
  includedErrors: IncludedRouters["errors"];
  stacks: IncludedRouters["routers"];
  stackErrors: IncludedRouters["errors"];
  rejected: SetAside[];
  accessLog: { enabled: boolean; log: string; warnings: string[] };
}

export interface EdgeHttps {
  strategy: EdgeConfig["tls"]["strategy"];
  certs: "den" | "distribution" | "none";
  serving: boolean | null;
  detail: string;
}

export const CERT_ISSUED_DEPRECATION =
  "certIssued is renamed certIssuedByDen (0.4.4) and goes in the release " +
  "after: it says whether Den minted the cert itself, so it is false under " +
  "tls strategy files while HTTPS serves. Read https.serving for that.";

export interface EdgeStatusDeps {
  containerState: (name: string) => string;
  caTrusted: (cfg: EdgeConfig) => boolean | null;
  issuedNames: (cfg: EdgeConfig) => string[] | null;
  included?: (cfg: EdgeConfig) => IncludedRouters;
  stacks?: (cfg: EdgeConfig) => IncludedRouters;
}

export function issuedCertNames(cfg: EdgeConfig): string[] | null {
  const stamp = path.join(cfg.stateDir, "certs", "names.txt");
  if (!fs.existsSync(stamp)) return null;
  return fs.readFileSync(stamp, "utf-8").split("\n").filter(Boolean);
}

const defaultDeps: EdgeStatusDeps = {
  containerState,
  caTrusted,
  issuedNames: issuedCertNames,
  included: includedRouters,
  stacks: stackRouters,
};

export function edgeRoutes(cfg: EdgeConfig): EdgeStatus["routes"] {
  return Object.entries(cfg.routes).map(([name, upstream]) => ({
    name,
    url: routeUrl(name, cfg),
    upstream,
  }));
}

export function edgeStatus(
  cfg: EdgeConfig,
  deps: EdgeStatusDeps = defaultDeps,
): EdgeStatus {
  const n = edgeNames(cfg.org);
  const state = deps.containerState(n.container);
  const issued = deps.issuedNames(cfg);
  const inc = (deps.included ?? includedRouters)(cfg);
  const stk = (deps.stacks ?? stackRouters)(cfg);
  return {
    org: cfg.org,
    container: n.container,
    state,
    up: state === "running",
    ports: cfg.ports,
    network: n.network,
    domains: edgeDomains(cfg),
    routes: edgeRoutes(cfg),
    certNames: issued ?? (cfg.tls.strategy === "none" ? [] : certNames(cfg)),
    certIssuedByDen: issued !== null,
    certIssued: issued !== null,
    https: {
      strategy: cfg.tls.strategy,
      certs:
        cfg.tls.strategy === "mkcert"
          ? "den"
          : cfg.tls.strategy === "files"
            ? "distribution"
            : "none",
      serving: cfg.tls.strategy === "none" ? false : null,
      detail:
        cfg.tls.strategy === "none"
          ? "tls: none: the edge serves http only"
          : "not probed",
    },
    deprecated: { certIssued: CERT_ISSUED_DEPRECATION },
    caTrusted: cfg.tls.strategy === "none" ? null : deps.caTrusted(cfg),
    tls: {
      strategy: cfg.tls.strategy,
      implicit: cfg.tlsFrom === "implicit",
      from: cfg.tlsFrom,
      ca:
        cfg.tls.strategy === "mkcert"
          ? caDir(cfg)
          : cfg.tls.strategy === "files"
            ? cfg.tls.ca
            : null,
    },
    included: inc.routers,
    includedErrors: inc.errors,
    stacks: stk.routers,
    stackErrors: stk.errors,
    rejected: listRejectedRoutes(cfg.stateDir),
    accessLog: {
      enabled: cfg.accessLog?.enabled === true,
      log: accessPaths(cfg.stateDir).log,
      warnings: edgeAccessWarnings(cfg),
    },
  };
}

export type TlsHandshake = (o: {
  host: string;
  port: number;
  servername: string;
  timeoutMs: number;
}) => Promise<{ ok: boolean; error?: string }>;

export const tlsHandshake: TlsHandshake = ({
  host,
  port,
  servername,
  timeoutMs,
}) =>
  new Promise((resolve) => {
    let settled = false;
    const done = (v: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(v);
    };
    const socket = tls.connect({
      host,
      port,
      servername,
      rejectUnauthorized: false,
    });
    const timer = setTimeout(
      () => done({ ok: false, error: `no TLS answer in ${timeoutMs}ms` }),
      timeoutMs,
    );
    socket.once("secureConnect", () => done({ ok: true }));
    socket.once("error", (e: NodeJS.ErrnoException) =>
      done({ ok: false, error: e.code ?? e.message }),
    );
    socket.once("close", () =>
      done({ ok: false, error: "closed before a TLS handshake" }),
    );
  });

export async function withHttpsServing(
  st: EdgeStatus,
  cfg: EdgeConfig,
  handshake: TlsHandshake = tlsHandshake,
): Promise<EdgeStatus> {
  if (cfg.tls.strategy === "none") return st;
  const set = (serving: boolean | null, detail: string): EdgeStatus => ({
    ...st,
    https: { ...st.https, serving, detail },
  });
  if (!st.ports)
    return set(
      null,
      "not probed: a proxy in front of the edge owns its ports (edge.publish: false)",
    );
  if (!st.up) return set(false, `the edge container is ${st.state}`);
  const port = st.ports.https;
  const servername = `${Object.keys(cfg.routes)[0] ?? "edge"}.${cfg.domain}`;
  const r = await handshake({
    host: "127.0.0.1",
    port,
    servername,
    timeoutMs: 1500,
  });
  return r.ok
    ? set(true, `TLS handshake answered on 127.0.0.1:${port} (${servername})`)
    : set(
        false,
        `no TLS on 127.0.0.1:${port} (${servername}): ${r.error ?? "failed"}`,
      );
}
