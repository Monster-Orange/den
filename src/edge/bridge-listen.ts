import { execFile } from "child_process";
import * as path from "path";
import { isDockerBridgeAddress } from "./docker-bridge.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readStateJson } from "../shared/state-backup.js";

export type BridgeListen = "auto" | "off";

export type BridgeOutcome =
  | { state: "listening"; address: string; plainHttp: boolean }
  | { state: "skipped"; why: string };

export type GatewayProbe = { address: string } | { why: string };

export function bridgeWanted(o: {
  platform: NodeJS.Platform;
  setting: BridgeListen;
  bindHost: string | undefined;
  edgeHere: boolean;
}): { why: string; quiet: boolean } | null {
  if (o.platform !== "linux")
    return { why: "not Linux: the edge reaches loopback", quiet: true };
  if (!o.edgeHere) return { why: "no edge set up here", quiet: true };
  if (o.setting === "off")
    return { why: "web.bridge_listen is off", quiet: false };
  if (o.bindHost !== undefined && o.bindHost.trim() !== "")
    return {
      why: `DEN_BIND_HOST is set (${o.bindHost.trim()}): only that address`,
      quiet: false,
    };
  return null;
}

export type Run = (
  cmd: string,
  args: string[],
  timeoutMs: number,
) => Promise<string>;

const realRun: Run = (cmd, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs, encoding: "utf-8", maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout))),
    );
  });

export async function bridgeGateway(
  run: Run = realRun,
  timeoutMs = 10_000,
): Promise<GatewayProbe> {
  let out: string;
  try {
    out = await run(
      "docker",
      [
        "network",
        "inspect",
        "bridge",
        "--format",
        "{{range .IPAM.Config}}{{.Gateway}} {{end}}",
      ],
      timeoutMs,
    );
  } catch (e) {
    const err = e as { code?: unknown; killed?: boolean; signal?: unknown };
    if (err.code === "ENOENT") return { why: "no docker CLI on PATH" };
    if (err.killed || err.signal)
      return {
        why: `the Docker daemon didn't answer within ${Math.round(timeoutMs / 1000)} s`,
      };
    return { why: "the Docker daemon isn't answering" };
  }
  const addrs = out.split(/\s+/).filter(Boolean);
  const address = addrs.find((a) => isDockerBridgeAddress(a));
  if (address) return { address };
  return addrs.length
    ? {
        why: `the bridge's gateway (${addrs[0]}) isn't a Docker bridge address (172.16.0.0/12)`,
      }
    : { why: "the Docker bridge has no gateway address" };
}

export function bridgeLine(o: BridgeOutcome, title: string): string {
  if (o.state === "listening")
    return (
      `Listening on the Docker bridge (${o.address}) for the edge` +
      (o.plainHttp ? "; plain HTTP because tls: none" : "")
    );
  return `Not on the Docker bridge: ${o.why}. The edge reaches ${title} only if it can reach 127.0.0.1.`;
}

export const bridgeStateFile = (stateDir: string) =>
  path.join(stateDir, "web-bridge.json");

export function writeBridgeState(
  stateDir: string,
  o: BridgeOutcome,
  now = new Date(),
): void {
  const file = bridgeStateFile(stateDir);
  writeFileAtomic(file, JSON.stringify({ ...o, at: now.toISOString() }));
}

export function readBridgeState(
  stateDir: string,
): (BridgeOutcome & { at?: string }) | null {
  try {
    const r = readStateJson(stateDir, bridgeStateFile(stateDir));
    if (!r.ok) return null;
    const v = (r.value ?? {}) as Record<string, unknown>;
    if (v.state === "listening" && typeof v.address === "string")
      return {
        state: "listening",
        address: v.address,
        plainHttp: v.plainHttp === true,
        ...(typeof v.at === "string" ? { at: v.at } : {}),
      };
    if (v.state === "skipped" && typeof v.why === "string")
      return {
        state: "skipped",
        why: v.why,
        ...(typeof v.at === "string" ? { at: v.at } : {}),
      };
    return null;
  } catch {
    return null;
  }
}
