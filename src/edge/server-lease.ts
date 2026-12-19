import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { getStateDir } from "../shared/paths.js";
import { edgeServerMode } from "./server-mode.js";
import { saveEdgeProof } from "./proof.js";

export interface ServerLease {
  root: string;
  port: number;
  urls: string[];
  container: string;
}

const leaseFile = () => path.join(getStateDir(), "edge-lease.json");

export const leaseDir = (): string => path.join(getStateDir(), "edge-lease");

export function serverLease(root: string): ServerLease | null {
  if (edgeServerMode(root) === "off") return null;
  return savedLease(root);
}

export function savedLease(root: string): ServerLease | null {
  let lease: ServerLease;
  try {
    lease = JSON.parse(fs.readFileSync(leaseFile(), "utf-8")) as ServerLease;
  } catch {
    return null;
  }
  const port = Number(lease?.port);
  return lease?.root === root && Number.isInteger(port) && port > 0
    ? lease
    : null;
}

export function leaseToken(): string | undefined {
  try {
    return (
      fs.readFileSync(path.join(leaseDir(), "token"), "utf-8").trim() ||
      undefined
    );
  } catch {
    return undefined;
  }
}

export function saveToken(token: string): void {
  fs.mkdirSync(leaseDir(), { recursive: true, mode: 0o700 });
  writeFileAtomic(path.join(leaseDir(), "token"), token + "\n", {
    mode: 0o600,
  });
}

export function saveLease(lease: ServerLease, proof?: string): void {
  if (proof) saveEdgeProof(leaseDir(), proof);
  fs.mkdirSync(getStateDir(), { recursive: true });
  writeFileAtomic(leaseFile(), JSON.stringify(lease, null, 2) + "\n", {
    mode: 0o600,
  });
}
