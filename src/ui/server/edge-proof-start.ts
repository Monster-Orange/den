import { adoptedMark } from "../../edge/adopted-guard.js";
import { readEdgeConfig } from "../../edge/config.js";
import { rotateEdgeProofAtStart, syncEdgeProof } from "../../edge/runtime.js";
import { recordAction } from "../../logs-audit/audit.js";

export function edgeProofAtStart(
  ports: ReadonlySet<number>,
  serverLog: (
    line: string,
    kind: "lifecycle" | "warn",
    actor?: string,
    stamp?: null,
  ) => void,
): void {
  if (adoptedMark(readEdgeConfig().stateDir)) return;
  rotateEdgeProofAtStart({
    readConfig: readEdgeConfig,
    ports,
    onRotated: () => {
      const line =
        "Den rotated the edge's proof once, since agents can no longer read the edge's state folder. People stay signed in";
      serverLog(`  Edge: ${line}`, "lifecycle", undefined, null);
      recordAction(null, { verb: "edge-proof-rotated", detail: line });
    },
    warn: (m) => serverLog(`  ⚠ Edge: ${m}`, "warn"),
  });
  const r = syncEdgeProof(readEdgeConfig(), ports);
  if (r === "written")
    serverLog(
      "  Edge: Den's route now carries the edge's proof (its dynamic file)",
      "lifecycle",
      undefined,
      null,
    );
  else if (r === "rotated")
    serverLog(
      "  Edge: a new edge proof for this version; the edge's dynamic file carries it, the old one no longer works",
      "lifecycle",
      undefined,
      null,
    );
}

export function restoreAfterUndo(
  syncProof: () => void,
  rejoin: () => void,
  serverLog: (line: string, kind: "warn") => void,
): void {
  try {
    syncProof();
  } catch (e) {
    serverLog(`  ⚠ Edge: ${(e as Error).message}`, "warn");
    throw e;
  } finally {
    rejoin();
  }
}
