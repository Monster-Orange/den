import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { brandSlug, defaultBrand } from "../shared/brand.js";
import { DEFAULT_PORT } from "../shared/constants.js";
import { getDistRoot } from "../shared/paths.js";
import { cachedRead } from "../shared/read-cache.js";
import { readManifestStacks } from "../projects/stacks/config.js";
import { getActiveWorkspaces } from "../projects/environment-manager/workspaces.js";
import { assertDomain, DEFAULT_TRAEFIK_IMAGE } from "./render.js";
import { tlsStrategyIds } from "./tls.js";
import { readAccessLogConfig } from "./access-log.js";
import { parseEdgeArgs } from "./edge-args.js";
import { parsePublishAddresses } from "./publish-addresses.js";
import type { DenRequest } from "./server-client.js";
import { serverLease } from "./server-lease.js";
import { edgeServerMode } from "./server-mode.js";
import type { EdgeConfig, EdgeTls } from "./types.js";

import { product } from "../shared/product.js";
export { DEFAULT_TRAEFIK_IMAGE };

interface RawEdge {
  org?: string;
  managed?: unknown;
  domain?: string;
  aliases?: string[];
  image?: string;
  workspaces?: string[];
  routes?: Record<string, string>;
  state_dir?: string;
  publish?: boolean;
  publish_addresses?: unknown;
  http_port?: number;
  https_port?: number;
  tls?: unknown;
  caroot?: string;
  issue_cert?: boolean;
  https_redirect?: boolean;
  docker_labels?: { network?: string } | boolean;
  include?: string;
  mounts?: Record<string, string>;
  networks?: string[];
  args?: string[];
  proxy_protocol?: { trusted_ips?: unknown } | null;
  upstream_idle_seconds?: unknown;
  address_recheck_seconds?: unknown;
  access_log?: unknown;
}

function readYaml(file: string): Record<string, unknown> {
  try {
    return (
      (yaml.parse(fs.readFileSync(file, "utf-8")) as Record<string, unknown>) ??
      {}
    );
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
}

function layers(root: string) {
  return {
    team: readYaml(path.join(root, product().configFile)),
    user: readYaml(path.join(root, "config", "local", "user.yml")),
  };
}

function expandHome(p: string): string {
  return p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p;
}

function resolvePath(p: string, root: string): string {
  const e = expandHome(p);
  return path.isAbsolute(e) ? e : path.join(root, e);
}

function list(v: unknown, name: string): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string"))
    throw new Error(`edge.${name} must be a list of strings`);
  return v as string[];
}

function dockerLabels(v: RawEdge["docker_labels"]): { network: string } | null {
  if (v === undefined || v === false) return null;
  const network = typeof v === "object" ? v.network : undefined;
  if (!network || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(network))
    throw new Error(
      "edge.docker_labels needs docker_labels.network: the Docker network " +
        "the edge reaches labelled containers on, e.g. { network: apps-network }",
    );
  return { network };
}

function mounts(v: RawEdge["mounts"], root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [host, target] of Object.entries(v ?? {})) {
    if (typeof target !== "string" || !path.posix.isAbsolute(target))
      throw new Error(
        `edge.mounts: "${host}" must map to an absolute container path, got "${String(target)}"`,
      );
    if (inDynamicFolder(target))
      throw new Error(
        `edge.mounts: "${host}" → "${target}" is the edge's dynamic folder; Den writes it. Use edge.include for dynamic config of your own.`,
      );
    if (readsStaticConfig(target))
      throw new Error(
        `edge.mounts: "${host}" → "${target}" is where Traefik reads its static config; Den sets the edge's static config itself. Mount it somewhere else (e.g. under /etc/edge/).`,
      );
    out[resolvePath(host, root)] = target;
  }
  return out;
}

function inDynamicFolder(target: string): boolean {
  const t = path.posix.normalize(target).replace(/(.)\/+$/, "$1");
  return t === "/etc/edge/dynamic" || t.startsWith("/etc/edge/dynamic/");
}

function readsStaticConfig(target: string): boolean {
  const t = path.posix.normalize(target).replace(/(.)\/+$/, "$1");
  const dirs = ["/etc/traefik", "/root/.config", "/"];
  if (["/etc", "/root", ...dirs].includes(t)) return true;
  return dirs.some((d) =>
    /^traefik\.(toml|ya?ml)$/i.test(path.posix.relative(d, t)),
  );
}

const TLS_KEYS: Record<string, string[]> = {
  none: ["strategy"],
  mkcert: ["strategy", "ca"],
  files: ["strategy", "ca", "include", "mounts"],
};

interface ResolvedTls {
  tls: EdgeTls;
  from: EdgeConfig["tlsFrom"];
  include?: string;
  mounts?: Record<string, string>;
}

function readTls(team: RawEdge, user: RawEdge, root: string): ResolvedTls {
  const raw = user.tls ?? team.tls;
  const caroot = user.caroot ?? team.caroot;
  const issue = user.issue_cert ?? team.issue_cert;
  const ids = tlsStrategyIds();
  const builtIns = ids.join(", ");
  if (raw === undefined) {
    const ca = caroot ? resolvePath(caroot, root) : null;
    return {
      tls:
        issue === false
          ? { strategy: "files", ca }
          : { strategy: "mkcert", ca },
      from: caroot === undefined && issue === undefined ? "implicit" : "legacy",
    };
  }
  const legacy = [
    ...(caroot !== undefined ? ["caroot"] : []),
    ...(issue !== undefined ? ["issue_cert"] : []),
  ];
  if (legacy.length)
    throw new Error(
      `edge.tls replaces edge.${legacy.join(" and edge.")}; remove ${legacy.length > 1 ? "them" : "it"} ` +
        "(caroot is tls.ca, issue_cert: false is tls.strategy: files).",
    );
  const obj: Record<string, unknown> =
    typeof raw === "string"
      ? { strategy: raw }
      : raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
  const id = obj.strategy;
  if (typeof id !== "string" || !id)
    throw new Error(
      `edge.tls must be a strategy id or { strategy: <id>, ... }; the built-ins are ${builtIns}`,
    );
  if (!ids.includes(id))
    throw new Error(
      `edge.tls.strategy "${id}" is not a known TLS strategy; the built-ins are ${builtIns}`,
    );
  const allowed = TLS_KEYS[id] ?? ["strategy"];
  for (const k of Object.keys(obj))
    if (!allowed.includes(k))
      throw new Error(
        `edge.tls.${k} does not apply to strategy ${id} (it takes ${allowed.join(", ")})`,
      );
  let ca: string | null = null;
  if (obj.ca !== undefined) {
    if (typeof obj.ca !== "string" || !obj.ca.trim())
      throw new Error(
        "edge.tls.ca must be the path to an existing CA directory",
      );
    ca = resolvePath(obj.ca, root);
  }
  if (
    obj.include !== undefined &&
    (typeof obj.include !== "string" || !obj.include)
  )
    throw new Error(
      "edge.tls.include must be a directory of dynamic-config files",
    );
  if (
    obj.mounts !== undefined &&
    (!obj.mounts || typeof obj.mounts !== "object" || Array.isArray(obj.mounts))
  )
    throw new Error("edge.tls.mounts must map host paths to container paths");
  const tls: EdgeTls =
    id === "none"
      ? { strategy: "none" }
      : { strategy: id as "mkcert" | "files", ca };
  return {
    tls,
    from: "explicit",
    include: obj.include as string | undefined,
    mounts: obj.mounts as Record<string, string> | undefined,
  };
}

function checkManaged(v: unknown): void {
  if (![undefined, true, false].includes(v as boolean | undefined))
    throw new Error("edge.managed must be true or false");
}

function sharing(
  team: RawEdge | undefined,
  user: RawEdge | undefined,
): { shared: boolean; org?: string; local: boolean } {
  checkManaged(user?.managed);
  if (user?.managed === false) {
    const dir: unknown = user.state_dir;
    if (!(user.org ?? team?.org) || typeof dir !== "string" || !dir.trim())
      throw new Error(
        "edge.managed: false in config/local/user.yml needs edge.org and edge.state_dir there, the keys that name the shared edge and its state folder",
      );
    return { shared: true, org: user.org ?? team?.org, local: true };
  }
  return { shared: team?.managed === false, org: team?.org, local: false };
}

export function hasEdgeBlock(root: string = getDistRoot()): boolean {
  const { team, user } = layers(root);
  const edge = team.edge as RawEdge | undefined;
  return (
    edge !== undefined &&
    !sharing(edge, user.edge as RawEdge | undefined).shared
  );
}

const NOT_MANAGED =
  "edge.managed is false: another Den runs this machine's edge, so this one never starts, stops or rewrites it";

export interface UnmanagedEdge {
  org: string;
  stateDir: string;
  hosts: string[];
}

export function readUnmanagedEdge(
  root: string = getDistRoot(),
): UnmanagedEdge | null {
  const r = cachedRead(`edge-unmanaged:${root}`, () => {
    try {
      return { edge: computeUnmanagedEdge(root) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  });
  if ("error" in r) throw new Error(r.error);
  return r.edge;
}

function computeUnmanagedEdge(root: string): UnmanagedEdge | null {
  const { team: t, user: u } = layers(root);
  const rawEdge = t.edge as RawEdge | undefined;
  const userEdge = u.edge as RawEdge | undefined;
  checkManaged(rawEdge?.managed);
  const share = sharing(rawEdge, userEdge);
  if (!share.shared) return null;
  const edge = { ...rawEdge, org: share.org } as RawEdge;
  if (!edge.org || !edge.domain)
    throw new Error("edge.managed: false still needs edge.org and edge.domain");
  assertDomain(edge.domain);
  const aliases = aliasesOf(edge, userEdge);
  const name = webRouteName(t);
  return {
    org: edge.org,
    stateDir: stateDirOf(edge, share.local ? (userEdge as RawEdge) : {}),
    hosts: [...new Set([edge.domain, ...aliases])].map((d) =>
      `${name}.${d}`.toLowerCase(),
    ),
  };
}

function aliasesOf(team: RawEdge, user: RawEdge | undefined): string[] {
  const aliases = user?.aliases ?? team.aliases ?? [];
  if (!Array.isArray(aliases))
    throw new Error("edge.aliases must be a list of domains");
  aliases.forEach(assertDomain);
  return aliases;
}

function stateDirOf(team: RawEdge, user: RawEdge): string {
  return expandHome(
    user.state_dir ??
      team.state_dir ??
      path.join(
        process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"),
        team.org ?? "",
        "edge",
      ),
  );
}

function webRouteName(team: Record<string, unknown>): string {
  const name = (team.brand as { name?: string } | undefined)?.name?.trim();
  return brandSlug({ ...defaultBrand(), name: name || defaultBrand().name });
}

function port(v: unknown, name: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535)
    throw new Error(`${name} must be a port number, got "${String(v)}"`);
  return n;
}

export function readWebPort(root: string = getDistRoot()): number {
  return serverLease(root)?.port ?? configuredWebPort(root);
}

export function explicitWebPort(root: string = getDistRoot()): number | null {
  const { team, user } = layers(root);
  const v =
    (user.web as { port?: number } | undefined)?.port ??
    (team.web as { port?: number } | undefined)?.port;
  return v === undefined ? null : port(v, "web.port");
}

export function configuredWebPort(root: string = getDistRoot()): number {
  return explicitWebPort(root) ?? port(DEFAULT_PORT, "web.port");
}

export function edgeServerRequest(root: string): DenRequest | null {
  if (edgeServerMode(root) === "off") return null;
  const { team: t, user: u } = layers(root);
  const team = (t.edge ?? {}) as RawEdge;
  const user = (u.edge ?? {}) as RawEdge;
  if (!team.domain) return null;
  const aliases = user.aliases ?? team.aliases ?? [];
  [team.domain, ...aliases].forEach(assertDomain);
  const { tls } = readTls(team, user, root);
  const source =
    tls.strategy === "none"
      ? { strategy: "none" as const }
      : tls.strategy === "mkcert"
        ? { strategy: "mkcert" as const, ...(tls.ca ? { ca: tls.ca } : {}) }
        : undefined;
  const name = webRouteName(t);
  return {
    label: name,
    root,
    names: [name],
    domains: [
      { name: team.domain, aliases, ...(source ? { tls: source } : {}) },
    ],
  };
}

function manifestStackNames(): string[] {
  try {
    return getActiveWorkspaces().flatMap((ws) =>
      Object.keys(readManifestStacks(ws)),
    );
  } catch {
    return [];
  }
}

export function readEdgeConfig(root: string = getDistRoot()): EdgeConfig {
  const r = cachedRead(`edge-config:${root}`, () => {
    try {
      return { config: computeEdgeConfig(root) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  });
  if ("error" in r) throw new Error(r.error);
  return r.config;
}

export function readStackEdge(root: string = getDistRoot()): EdgeConfig {
  const r = cachedRead(`edge-stack:${root}`, () => {
    try {
      return readUnmanagedEdge(root)
        ? {
            config: {
              ...computeEdgeConfig(root, true),
              managed: false as const,
            },
          }
        : { config: readEdgeConfig(root) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  });
  if ("error" in r) throw new Error(r.error);
  return r.config;
}

function computeEdgeConfig(root: string, shared = false): EdgeConfig {
  const { team: t, user: u } = layers(root);
  const rawTeam = (t.edge ?? {}) as RawEdge;
  const user = (u.edge ?? {}) as RawEdge;
  checkManaged(rawTeam.managed);
  const share = sharing(rawTeam, user);
  if (share.shared && !shared) throw new Error(NOT_MANAGED);
  const team: RawEdge = share.shared ? { ...rawTeam, org: share.org } : rawTeam;
  if (!team.org || !team.domain)
    throw new Error(
      `${product().configFile} has no \`edge:\` block with \`org\` and \`domain\` — ` +
        "add one to give this instance its own HTTPS edge.",
    );
  if (!/^[a-z0-9-]+$/.test(team.org))
    throw new Error(
      `edge.org "${team.org}" must be lowercase letters, digits and dashes`,
    );
  assertDomain(team.domain);
  const aliases = aliasesOf(team, user);
  const publish = user.publish ?? team.publish ?? true;
  const publishAddresses = parsePublishAddresses(
    user.publish_addresses ?? team.publish_addresses,
  );
  const tls = readTls(team, user, root);
  if (tls.include !== undefined && team.include !== undefined)
    throw new Error(
      "edge.include and edge.tls.include are both set; keep one (tls.include for files' certs)",
    );
  const include = tls.include ?? team.include;
  const configuredStateDir = stateDirOf(team, user);
  return {
    org: team.org,
    domain: team.domain,
    aliases,
    image: user.image ?? team.image ?? DEFAULT_TRAEFIK_IMAGE,
    workspaces: user.workspaces ?? team.workspaces ?? ["main"],
    subzones: [
      ...new Set([
        ...Object.keys((t.stacks as Record<string, unknown>) ?? {}),
        ...manifestStackNames(),
      ]),
    ].sort(),
    routes: {
      [webRouteName(t)]: `http://host.docker.internal:${readWebPort(root)}`,
      ...(team.routes ?? {}),
      ...(user.routes ?? {}),
    },
    namedRoutes: [
      ...new Set([
        ...Object.keys(team.routes ?? {}),
        ...Object.keys(user.routes ?? {}),
      ]),
    ],
    ports: publish
      ? {
          http: port(user.http_port ?? team.http_port ?? 80, "edge.http_port"),
          https: port(
            user.https_port ?? team.https_port ?? 443,
            "edge.https_port",
          ),
        }
      : null,
    ...(publish && publishAddresses ? { publishAddresses } : {}),
    stateDir:
      process.env.DEN_EDGE_DIR !== undefined
        ? expandHome(process.env.DEN_EDGE_DIR)
        : configuredStateDir,
    ...(process.env.DEN_EDGE_DIR !== undefined &&
    expandHome(process.env.DEN_EDGE_DIR) !== configuredStateDir
      ? { defaultStateDir: configuredStateDir }
      : {}),
    tls: tls.tls,
    tlsFrom: tls.from,
    httpsRedirect: (user.https_redirect ?? team.https_redirect) !== false,
    dockerLabels: dockerLabels(user.docker_labels ?? team.docker_labels),
    include: include ? resolvePath(include, root) : null,
    mounts: mounts(
      { ...(team.mounts ?? {}), ...(user.mounts ?? {}), ...(tls.mounts ?? {}) },
      root,
    ),
    networks: [
      ...new Set([
        ...list(team.networks, "networks"),
        ...list(user.networks, "networks"),
      ]),
    ],
    args: edgeArgs([...list(team.args, "args"), ...list(user.args, "args")]),
    proxyProtocolTrustedIps: proxyProtocolIps(
      user.proxy_protocol ?? team.proxy_protocol,
    ),
    upstreamIdleSeconds: upstreamIdle(
      user.upstream_idle_seconds ?? team.upstream_idle_seconds,
    ),
    addressRecheckSeconds: addressRecheck(
      user.address_recheck_seconds ?? team.address_recheck_seconds,
    ),
    accessLog: readAccessLogConfig(user.access_log ?? team.access_log),
  };
}

function edgeArgs(args: string[]): string[] {
  parseEdgeArgs(args);
  return args;
}

export function addressRecheck(v: unknown): number {
  if (v === undefined || v === null) return 60;
  if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 300)
    return v;
  throw new Error(
    "edge.address_recheck_seconds must be a whole number of seconds, 1 to 300",
  );
}

export function upstreamIdle(v: unknown): number {
  if (v === undefined || v === null) return 1;
  if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 600)
    return v;
  throw new Error(
    "edge.upstream_idle_seconds must be a whole number of seconds, 1 to 600",
  );
}

export function proxyProtocolIps(v: RawEdge["proxy_protocol"]): string[] {
  if (v === undefined || v === null) return [];
  if (typeof v !== "object" || Array.isArray(v))
    throw new Error(
      "edge.proxy_protocol must be a map: { trusted_ips: [...] }",
    );
  for (const k of Object.keys(v))
    if (k !== "trusted_ips")
      throw new Error(
        `edge.proxy_protocol: unknown key "${k}" (known: trusted_ips)`,
      );
  const ips = list(v.trusted_ips, "proxy_protocol.trusted_ips");
  for (const ip of ips) {
    const [addr, bits, more] = ip.split("/");
    const fam = net.isIP(addr);
    const max = fam === 6 ? 128 : 32;
    if (
      !fam ||
      more !== undefined ||
      (bits !== undefined && (!/^\d{1,3}$/.test(bits) || Number(bits) > max))
    )
      throw new Error(
        `edge.proxy_protocol.trusted_ips: "${ip}" is not an IP address or CIDR`,
      );
  }
  return ips;
}
