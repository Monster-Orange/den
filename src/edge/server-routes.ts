import { thisDen } from "../projects/stacks/claims.js";
import { getDistRoot } from "../shared/paths.js";
import {
  API_VERSION,
  connectEdge,
  EdgeError,
  type EdgeErrorCode,
  type OwnedRoute,
  type Route,
} from "./server-client.js";
import { leaseToken, serverLease } from "./server-lease.js";

export interface StackServer {
  container: string;
  pending: Map<string, Route[] | null>;
  flush(): Promise<EdgeErrorCode[]>;
  holders(): Promise<OwnedRoute[]>;
  remove(set: string): Promise<EdgeErrorCode[]>;
}

export function sharedEdgeSilent(root: string = getDistRoot()): boolean {
  try {
    return !!serverLease(root) && !!leaseToken();
  } catch {
    return false;
  }
}

export async function stackServer(
  root: string = getDistRoot(),
): Promise<StackServer | null> {
  const token = leaseToken();
  if (!token || !serverLease(root)) return null;
  const client = connectEdge();
  const up = await connectEdge({ timeoutMs: 3_000 })
    .status()
    .catch(() => null);
  if (up?.api !== API_VERSION) return null;
  const owner = thisDen().id;
  const pending = new Map<string, Route[] | null>();
  const flush = async (): Promise<EdgeErrorCode[]> => {
    const problems: EdgeErrorCode[] = [];
    for (const [set, routes] of [...pending]) {
      pending.delete(set);
      try {
        if (routes === null) await client.deleteRoutes(owner, set, token);
        else await client.putRoutes(owner, set, routes, token);
      } catch (e) {
        if (e instanceof EdgeError && e.code === "docker_down")
          problems.push(e.code);
        else throw e;
      }
    }
    return problems;
  };
  return {
    container: up.container,
    pending,
    flush,
    holders: () => client.routes(),
    remove: async (set) => {
      pending.set(set, null);
      try {
        return await flush();
      } catch (e) {
        if (e instanceof EdgeError) return [e.code];
        throw e;
      }
    },
  };
}
