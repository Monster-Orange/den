import { readStackEdge } from "../edge/config.js";
import type { EdgeConfig } from "../edge/types.js";
import { orphanClaims } from "../projects/stacks/claims.js";
import { assertStackCa } from "../projects/stacks/stack-cert.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export function sharedEdgeLines(
  title: string,
  cli: string,
  load: () => EdgeConfig = () => readStackEdge(),
): { lines: string[]; checks: OnboardCheck[] } {
  let edge: EdgeConfig;
  try {
    edge = load();
  } catch {
    return { lines: [], checks: [] };
  }
  const rows: { name: string; id: string; detail: string }[] = [];
  try {
    assertStackCa(edge);
  } catch (e) {
    rows.push({
      name: "stack cert",
      id: "edge_stack_ca",
      detail: (e as Error).message,
    });
  }
  const orphans = orphanClaims(edge.stateDir);
  if (orphans.length)
    rows.push({
      name: "stack claims",
      id: "edge_stack_claims",
      detail: `Claimed by a Den whose folder is gone: ${orphans
        .map((o) => `${o.stack} (${o.owner.root})`)
        .join(", ")}. Free each with \`${cli} stack release <name>\`.`,
    });
  return {
    lines: rows.length
      ? [
          "",
          `${title} doctor: shared edge`,
          "",
          ...rows.map((r) => `  ${r.name}  ⚠  ${r.detail}`),
        ]
      : [],
    checks: rows.map((r) => ({ id: r.id, status: "warn", detail: r.detail })),
  };
}
