import type * as http from "http";
import { recordAction } from "../logs-audit/audit.js";
import { denProcessPids } from "./den-procs.js";
import { agentRecordSessionIds, agentSessionRootPids } from "./person-here.js";
import { callerLine, callerPid, personTokenPlace } from "./token-binding.js";
import { isLoopbackAddress } from "./request-guard.js";
import type { PersonTokenPlace } from "./person-token-check.js";

export function denPidsNow(stateDir: string): number[] | null {
  const recorded = denProcessPids(stateDir);
  return recorded ? [process.pid, ...recorded] : null;
}

export function personTokenFrom(
  req: http.IncomingMessage,
  stateDir: string,
  edgeProved: boolean,
): PersonTokenPlace {
  let from: PersonTokenPlace;
  try {
    const ids = agentRecordSessionIds(stateDir);
    from = personTokenPlace({
      loopback: isLoopbackAddress(req.socket?.remoteAddress),
      edgeProved,
      line: callerLine(req),
      roots: ids ? agentSessionRootPids(stateDir, ids) : null,
    });
  } catch {
    from = "unknown";
  }
  if (from !== "ok")
    recordAction(
      null,
      {
        verb: "person-token",
        detail: `the person's token from ${from === "in_agent" ? "an agent's processes" : "a process Den couldn't place"} (pid ${callerPid(req) ?? "?"}): ${req.method ?? "GET"} ${new URL(req.url ?? "/", "http://x").pathname}`,
        outcome: "refused" as const,
        reason:
          from === "in_agent"
            ? "person_token_in_agent"
            : "person_token_unplaced",
      },
      "person",
    );
  return from;
}
