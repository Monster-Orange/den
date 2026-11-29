import * as fs from "fs";
import * as path from "path";
import {
  EDGE_PROOF_GENERATION,
  edgeProofGenerationFile,
} from "../../../../src/shared/edge/proof.js";

export const TEST_EDGE_PROOF = "5e".repeat(32);

export const EDGE_PROOF = { "x-den-edge-proof": TEST_EDGE_PROOF } as const;

export function writeTestEdgeProof(edgeDir: string): void {
  fs.mkdirSync(edgeDir, { recursive: true });
  fs.writeFileSync(path.join(edgeDir, "den-edge-proof"), TEST_EDGE_PROOF, {
    mode: 0o600,
  });
  fs.writeFileSync(
    edgeProofGenerationFile(edgeDir),
    `${EDGE_PROOF_GENERATION}\n`,
    { mode: 0o600 },
  );
  fs.writeFileSync(
    path.join(edgeDir, "proof-rotated.json"),
    JSON.stringify({ at: "2026-01-01T00:00:00.000Z", rotated: true }) + "\n",
    { mode: 0o600 },
  );
}
