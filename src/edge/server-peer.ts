import * as fs from "fs";
import { getDistRoot } from "../shared/paths.js";
import { readEdgeConfig } from "./config.js";
import type { EdgeSeen } from "./edge-peer-cache.js";
import { edgeContainer, namedContainer } from "./exposure.js";
import { edgeNames } from "./render.js";
import { leaseDir, serverLease } from "./server-lease.js";

export function edgeProofDir(own: string | null): string | null {
  return serverLease(getDistRoot()) ? leaseDir() : own;
}

export async function readEdgePeers(
  identity: () => { org: string; stateDir: string },
): Promise<EdgeSeen> {
  const none = { id: null, addresses: [] };
  const lease = serverLease(getDistRoot());
  if (lease) return (await namedContainer(lease.container)) ?? none;
  const cfg = identity();
  let root = cfg.stateDir;
  try {
    root = fs.realpathSync(root);
  } catch {
    /* empty */
  }
  return (await edgeContainer({ root, org: cfg.org })) ?? none;
}

export function edgeNetworkNames(
  unmanaged: () => { org: string } | null,
): string[] | null {
  try {
    const lease = serverLease(getDistRoot());
    if (lease) return [lease.container];
    const cfg = readEdgeConfig();
    return [edgeNames(cfg.org).network, ...cfg.networks];
  } catch {
    const u = unmanaged();
    return u ? [edgeNames(u.org).network] : null;
  }
}
