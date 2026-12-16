import * as fs from "fs";
import { getDistRoot } from "../shared/paths.js";
import { readEdgeConfig } from "./config.js";
import type { EdgeSeen } from "./edge-peer-cache.js";
import { edgeContainer, namedContainer } from "./exposure.js";
import { edgeNames } from "./render.js";
import { leaseDir, serverLease } from "./server-lease.js";
import { edgeServerMode } from "./server-mode.js";

export function edgeProofDir(
  own: () => string | null,
  root: string = getDistRoot(),
): string | null {
  return serverLease(root) ? leaseDir() : own();
}

export function edgeModeProblem(root?: string): string | null {
  try {
    edgeServerMode(root ?? getDistRoot());
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export function leasedProofDir(root: string = getDistRoot()): string | null {
  try {
    return serverLease(root) ? leaseDir() : null;
  } catch {
    return null;
  }
}

export function ownEdgeNote(root: string = getDistRoot()): string | null {
  try {
    return serverLease(root)
      ? "a lease from the shared edge is in force: requests through this Den's own edge are not believed, so everyone signs in. Set edge.server: off to use the own edge."
      : null;
  } catch {
    return null;
  }
}

export function proofDirCache(
  own: () => string | null,
  root: () => string = getDistRoot,
  now: () => number = Date.now,
  ttlMs = 10_000,
): () => string | null {
  let at = -Infinity;
  let dir: string | null = null;
  return () => {
    if (now() - at > ttlMs) {
      try {
        dir = edgeProofDir(own, root());
      } catch {
        dir = null;
      }
      at = now();
    }
    return dir;
  };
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
