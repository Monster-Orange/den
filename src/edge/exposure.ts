import { execFile } from "child_process";
import { promises as dns } from "dns";
import * as net from "net";
import * as fs from "fs";
import {
  commandServesApi,
  EDGE_ORG_LABEL,
  EDGE_ROOT_LABEL,
  edgeNames,
} from "./render.js";
import { parseEdgeInspect } from "./spec.js";
import type { EdgeConfig } from "./types.js";

function isLoopbackAddress(addr: string): boolean {
  const a = addr.toLowerCase().replace(/^::ffff:/, "");
  return a === "::1" || (net.isIPv4(a) && a.startsWith("127."));
}

export function edgeExposedMessage(unattested: "local" | "signin"): string {
  return unattested === "local"
    ? "Your edge is reachable from other machines, and web.edge_unattested is local: anyone it can't place can use terminals. Remove the key to have them sign in."
    : "Your edge is reachable from other machines. A browser it can't place as this one signs in first (Sign in with GitHub, or a pairing link).";
}

export const EDGE_SIGNIN_NOTE =
  "Other devices reach this Den at its address; each one signs in first (Sign in with GitHub, or a pairing link).";

export const EDGE_EXPOSED_MESSAGE = edgeExposedMessage("signin");

export interface ExposureDeps {
  lookup?: (host: string) => Promise<string[]>;
  portBindings?: (container: string) => Promise<unknown>;
}

async function lookupAll(host: string): Promise<string[]> {
  try {
    return (await dns.lookup(host, { all: true })).map((a) => a.address);
  } catch {
    return [];
  }
}

export function inspectPortBindings(container: string): Promise<unknown> {
  return new Promise((resolve) => {
    execFile(
      "docker",
      ["inspect", "--format", "{{json .HostConfig.PortBindings}}", container],
      { timeout: 5000 },
      (err, stdout) => {
        if (err) return resolve(null);
        try {
          resolve(JSON.parse(String(stdout)));
        } catch {
          resolve(null);
        }
      },
    );
  });
}

function reachableBindings(bindings: unknown): { ip: string; port: string }[] {
  if (!bindings || typeof bindings !== "object") return [];
  return Object.entries(bindings as object).flatMap(([port, list]) =>
    Array.isArray(list)
      ? (list as { HostIp?: string; HostPort?: string }[])
          .map((b) => ({
            ip: String(b?.HostIp ?? ""),
            port: String(b?.HostPort || port),
          }))
          .filter((b) => !isLoopbackAddress(b.ip))
      : [],
  );
}

export function publishedBeyondLoopback(bindings: unknown): string | null {
  const b = reachableBindings(bindings)[0];
  if (!b) return null;
  return ["", "0.0.0.0", "::"].includes(b.ip)
    ? `the edge publishes ${b.port} on every interface`
    : `the edge publishes ${b.port} on ${b.ip}`;
}

export async function edgeExposure(
  hosts: readonly string[],
  container: string | null,
  deps: ExposureDeps = {},
): Promise<string | null> {
  const lookup = deps.lookup ?? lookupAll;
  for (const h of hosts) {
    const away = (await lookup(h)).find((a) => !isLoopbackAddress(a));
    if (away) return `${h} resolves to ${away}`;
  }
  if (!container || hosts.length === 0) return null;
  const bindings = await (deps.portBindings ?? inspectPortBindings)(container);
  return publishedBeyondLoopback(bindings);
}

export async function edgeNetworkSubnets(
  names: readonly string[],
  inspect: (name: string) => Promise<unknown> = inspectNetworkIpam,
): Promise<{ address: string; netmask: string }[]> {
  const out: { address: string; netmask: string }[] = [];
  for (const n of [...new Set(names)]) {
    const ipam = await inspect(n);
    if (!Array.isArray(ipam)) continue;
    for (const c of ipam as { Subnet?: unknown }[]) {
      const s = cidrToSubnet(String(c?.Subnet ?? ""));
      if (s) out.push(s);
    }
  }
  return out;
}

export function cidrToSubnet(
  cidr: string,
): { address: string; netmask: string } | null {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(cidr.trim());
  if (!m) return null;
  const bits = Number(m[2]);
  if (bits < 8 || bits > 32) return null;
  if (m[1].split(".").some((o) => Number(o) > 255)) return null;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  const netmask = [24, 16, 8, 0].map((s) => (mask >>> s) & 255).join(".");
  return { address: m[1], netmask };
}

function inspectNetworkIpam(name: string): Promise<unknown> {
  return new Promise((resolve) => {
    execFile(
      "docker",
      ["network", "inspect", "--format", "{{json .IPAM.Config}}", name],
      { timeout: 5000 },
      (err, stdout) => {
        if (err) return resolve(null);
        try {
          resolve(JSON.parse(String(stdout)));
        } catch {
          resolve(null);
        }
      },
    );
  });
}

export function networkAddresses(json: string): string[] {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return [];
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return [];
  const out: string[] = [];
  for (const n of Object.values(v as Record<string, unknown>)) {
    const o = (n ?? {}) as { IPAddress?: unknown; GlobalIPv6Address?: unknown };
    for (const a of [o.IPAddress, o.GlobalIPv6Address])
      if (typeof a === "string" && net.isIP(a)) out.push(a);
  }
  return [...new Set(out)];
}

export type DockerRun = (args: string[]) => Promise<string>;

const dockerRun: DockerRun = (args) =>
  new Promise((resolve, reject) =>
    execFile("docker", args, { timeout: 5000 }, (err, stdout) =>
      err ? reject(err) : resolve(String(stdout)),
    ),
  );

export async function edgeContainerAddresses(
  edge: { root: string; org: string },
  run: DockerRun = dockerRun,
): Promise<string[]> {
  return (await edgeContainer(edge, run))?.addresses ?? [];
}

export async function edgeContainer(
  edge: { root: string; org: string },
  run: DockerRun = dockerRun,
): Promise<{ id: string; addresses: string[] } | null> {
  const name = `/${edgeNames(edge.org).container}`;
  try {
    const ids = (
      await run([
        "ps",
        "--filter",
        `label=${EDGE_ROOT_LABEL}=${edge.root}`,
        "--format",
        "{{.ID}}",
      ])
    )
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[0-9a-f]+$/i.test(l));
    for (const id of ids) {
      const line = (
        await run([
          "inspect",
          "--type",
          "container",
          "--format",
          `{{.Id}}|{{.Name}}|{{index .Config.Labels "${EDGE_ORG_LABEL}"}}|{{index .Config.Labels "${EDGE_ROOT_LABEL}"}}|{{json .NetworkSettings.Networks}}`,
          id,
        ])
      ).trim();
      const [full, n, org, root, ...nets] = line.split("|");
      if (n === name && org === edge.org && root === edge.root)
        return { id: full, addresses: networkAddresses(nets.join("|")) };
    }
    return null;
  } catch {
    return null;
  }
}

export async function namedContainer(
  name: string,
  run: DockerRun = dockerRun,
): Promise<{ id: string; addresses: string[] } | null> {
  try {
    const line = (
      await run([
        "inspect",
        "--type",
        "container",
        "--format",
        "{{.Id}}|{{json .NetworkSettings.Networks}}",
        name,
      ])
    ).trim();
    const [id, ...nets] = line.split("|");
    return { id, addresses: networkAddresses(nets.join("|")) };
  } catch {
    return null;
  }
}

function realOrSelf(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

export async function runningEdgeServesApi(
  cfg: Pick<EdgeConfig, "org" | "stateDir">,
  run: DockerRun = dockerRun,
): Promise<boolean> {
  try {
    const out = await run([
      "inspect",
      "--type",
      "container",
      edgeNames(cfg.org).container,
    ]);
    const e = parseEdgeInspect(out);
    if (!e?.running) return false;
    const v = JSON.parse(out) as unknown;
    const c = (Array.isArray(v) ? v[0] : v) as {
      Config?: { Labels?: Record<string, string> };
    };
    const root = c?.Config?.Labels?.[EDGE_ROOT_LABEL];
    if (!root || realOrSelf(root) !== realOrSelf(cfg.stateDir)) return false;
    return commandServesApi(e.spec.command);
  } catch (err) {
    const m = String((err as Error)?.message ?? err);
    if (
      (err as NodeJS.ErrnoException)?.code === "ENOENT" ||
      /No such (container|object)/i.test(m)
    )
      return false;
    throw err;
  }
}

const dockerStop: DockerRun = (args) =>
  new Promise((resolve, reject) =>
    execFile("docker", args, { timeout: 30_000 }, (err, stdout) =>
      err ? reject(err) : resolve(String(stdout)),
    ),
  );

export async function stopEdgeContainer(
  cfg: Pick<EdgeConfig, "org">,
  run: DockerRun = dockerStop,
): Promise<void> {
  await run(["stop", "--time", "5", edgeNames(cfg.org).container]);
}
