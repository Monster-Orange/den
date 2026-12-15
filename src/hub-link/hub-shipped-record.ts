import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { featuresOf } from "../shared/features.js";

const FILE = "release-shipped.json";
const KEPT = 200;

export interface Sent {
  product: string;
  version: string;
  hub: string;
  state: "sent" | "retry" | "refused" | "absent";
  status?: number;
  field?: string;
  why?: "scope";
  attempts: number;
  nextAt?: number;
}

export function readSent(stateDir: string): Record<string, Sent> {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(stateDir, FILE), "utf-8"),
    ) as unknown;
    return v && typeof v === "object" ? (v as Record<string, Sent>) : {};
  } catch {
    return {};
  }
}

export function keep(stateDir: string, key: string, entry: Sent): void {
  const all = Object.entries(readSent(stateDir)).filter(([k]) => k !== key);
  all.push([key, entry]);
  writeFileAtomic(
    path.join(stateDir, FILE),
    JSON.stringify(Object.fromEntries(all.slice(-KEPT))),
    { mode: 0o600 },
  );
}

export function shippedRows(
  stateDir: string,
  config: { features?: unknown },
  hubUrl?: string,
): {
  lines: string[];
  checks: {
    id: "hub:release-shipped";
    status: "warn";
    detail: string;
  }[];
} {
  if (!featuresOf(config).releases) return { lines: [], checks: [] };
  const refused = Object.values(readSent(stateDir)).filter(
    (s) => s.state === "refused" && (!hubUrl || s.hub === hubUrl),
  );
  const details = refused.map(
    (s) =>
      `Hub was not told that ${s.product} ${s.version} shipped: it answered ${s.status ?? "no"}${s.field ? ` (field ${s.field})` : ""}${s.why === "scope" ? ": the token's person may not edit content, or does not see every project" : ""}`,
  );
  return {
    lines: details.map((d) => `  release shipped  ⚠  ${d}`),
    checks: details.map((detail) => ({
      id: "hub:release-shipped",
      status: "warn",
      detail,
    })),
  };
}
