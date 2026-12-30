import { proofIsCurrent, readEdgeProof } from "../edge/proof.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export function sharedEdgeProofLines(
  title: string,
  cli: string,
  leased: () => string | null,
  badMode: () => string | null,
): { lines: string[]; check: OnboardCheck } | null {
  const heading = ["", `${title} doctor: Edge proof`, ""];
  const wrong = badMode();
  if (wrong)
    return {
      lines: [
        ...heading,
        `  edge setting  ⚠  ${wrong}. Set it in the config file, then run \`${cli} web restart\``,
      ],
      check: { id: "edge_server_setting", status: "warn", detail: wrong },
    };
  const dir = leased();
  if (!dir) return null;
  const ok = !!readEdgeProof(dir) && proofIsCurrent(dir);
  return {
    lines: [
      ...heading,
      `  edge proof  ${ok ? "✓" : "⚠"}  ${ok ? `the shared edge gives ${title} its proof; requests through it are believed only with it` : `${title} has no current proof from the shared edge yet. Run \`${cli} web restart\``}`,
    ],
    check: {
      id: "edge_proof",
      status: ok ? "ok" : "warn",
      detail: ok
        ? "shared edge proof"
        : "no current proof from the shared edge",
    },
  };
}
