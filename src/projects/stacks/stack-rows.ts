import { spawnSync } from "child_process";
import { edgeNames } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import { withoutAddedOp } from "../../secrets/command-op.js";
import { product } from "../../shared/product.js";
export interface ComposeRow {
  project: string;
  service: string;
  state: string;
  status: string;
  name?: string;
}

export function judgeStackRows(
  rows: ComposeRow[],
  project: string,
  service?: string,
  expected: readonly string[] = [],
): { ok: boolean; detail: string } {
  const mine = rows.filter(
    (r) => r.project === project && (!service || r.service === service),
  );
  if (!mine.length)
    return {
      ok: false,
      detail: `${project}${service ? `/${service}` : ""}: not running`,
    };
  const bad = mine.filter(
    (r) =>
      r.state !== "running" ||
      /\((unhealthy|health: starting)\)/.test(r.status),
  );
  const have = new Set(mine.map((r) => r.service));
  const wrong = [
    ...bad.map((r) => `${r.service}\t${r.state}\t${r.status}`),
    ...expected.filter((n) => !have.has(n)).map((n) => `${n}\tno container`),
  ];
  return wrong.length
    ? { ok: false, detail: wrong.join("; ") }
    : { ok: true, detail: `${mine.length} container(s) running` };
}

export function ownEdgeNetworks(edge: EdgeConfig): Set<string> {
  return new Set([
    edgeNames(edge.org).network,
    ...(edge.networks ?? []),
    ...(edge.dockerLabels ? [edge.dockerLabels.network] : []),
  ]);
}

export function startStopped(
  stack: string,
  checked: boolean,
  start: () => void,
): void {
  try {
    start();
  } catch (e) {
    if (!checked && e instanceof Error)
      e.message += `\nStack ${stack} is stopped now. Start it with \`${product().cli} stack up ${stack}\`.`;
    throw e;
  }
}

export function usedByOthers(
  edge: EdgeConfig,
  network: string,
  project: string,
): boolean {
  const mine = new Set(["", project, edgeNames(edge.org).project]);
  const found = spawnSync(
    "docker",
    [
      "ps",
      "--filter",
      `network=${network}`,
      "--format",
      '{{.Label "com.docker.compose.project"}}',
    ],
    { encoding: "utf-8", env: withoutAddedOp({ ...process.env }) },
  );
  return (found.stdout ?? "").split("\n").some((p) => !mine.has(p.trim()));
}
