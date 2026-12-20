import chalk from "chalk";
import { getDistRoot } from "../shared/paths.js";
import { API_VERSION, connectEdge } from "./server-client.js";
import { serverLease } from "./server-lease.js";

function target(to: { port: number; container?: string }): string {
  return to.container ? `${to.container}:${to.port}` : `localhost:${to.port}`;
}

export async function printSharedEdge(): Promise<boolean> {
  const lines = await sharedEdgeLines();
  for (const line of lines ?? []) console.log(line);
  return lines !== null;
}

export async function sharedEdgeLines(
  root: string = getDistRoot(),
): Promise<string[] | null> {
  if (!serverLease(root)) return null;
  const client = connectEdge({ timeoutMs: 3_000 });
  const status = await client.status().catch(() => null);
  if (status?.api !== API_VERSION) return null;
  const [routes, claims] = await Promise.all([
    client.routes(),
    client.claims(),
  ]);
  return [
    chalk.bold(`shared edge ${status.container} (version ${status.version})`),
    `  state      ${status.docker ? "docker up" : "docker DOWN: routes apply when it is back"}`,
    `  https      ${status.https ? "on" : "off"}${status.publish ? "" : " (a proxy in front owns the ports)"}`,
    `  domains    ${status.domains.map((d) => d.name).join(", ") || "none"}`,
    `  claims     ${claims.length}`,
    ...routes.map(
      (r) =>
        `  ${r.host}  → ${target(r.to as { port: number; container?: string })}  [${r.owner}] ${r.state}`,
    ),
  ];
}
