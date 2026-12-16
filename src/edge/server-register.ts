import { thisDen } from "../projects/stacks/claims.js";
import { getDistRoot } from "../shared/paths.js";
import type { PortHolder } from "../doctor/setup-web.js";
import { configuredWebPort, edgeServerRequest, explicitWebPort } from "./config.js";
import {
  API_VERSION,
  connectEdge,
  EdgeError,
  type EdgeErrorCode,
} from "./server-client.js";
import { edgeServerMode } from "./server-mode.js";
import {
  leaseToken,
  saveLease,
  saveToken,
  serverLease,
} from "./server-lease.js";

export interface TakeWebPort {
  root?: string;
  holder(port: number): Promise<PortHolder>;
  refused?(e: EdgeError): void;
}

export interface TakenPort {
  port: number;
  url: string | null;
  previous?: number;
  conflicts: string[];
  problem?: EdgeErrorCode;
  ignored?: number;
}

export async function takeWebPort({
  root = getDistRoot(),
  holder,
  refused,
}: TakeWebPort): Promise<TakenPort | null> {
  if (edgeServerMode(root) === "off") return null;
  const client = connectEdge();
  const status = await connectEdge({ timeoutMs: 3_000 })
    .status()
    .catch(() => null);
  if (status?.api !== API_VERSION) return null;

  const before = serverLease(root)?.port;
  const current = before ?? configuredWebPort(root);
  const { id } = thisDen();
  try {
    const request = edgeServerRequest(root);
    if (!request) return null;
    const got = await client.register(
      id,
      {
        ...request,
        preferredPort: current,
        listening: (await holder(current)).kind === "ours",
      },
      leaseToken(),
    );
    if (got.token) saveToken(got.token);
    const lease = {
      root,
      port: got.port,
      urls: got.urls,
      container: status.container,
    };
    let problem = got.applied ? undefined : got.problem;
    if ((await holder(lease.port)).kind === "other") {
      const moved = await client.newPort(id, "port_taken", leaseToken()!);
      lease.port = moved.port;
      problem = moved.applied ? undefined : moved.problem;
    }
    const chosen = explicitWebPort(root);
    saveLease(lease, got.proof);
    return {
      port: lease.port,
      url: lease.urls[0] ?? null,
      conflicts: got.conflicts,
      ...(problem ? { problem } : {}),
      ...(before !== undefined && chosen !== null && chosen !== before
        ? { ignored: chosen }
        : {}),
      ...(lease.port === current ? {} : { previous: current }),
    };
  } catch (e) {
    refused?.(
      e instanceof EdgeError
        ? e
        : new EdgeError("internal", { reason: (e as Error).message }),
    );
    return null;
  }
}
