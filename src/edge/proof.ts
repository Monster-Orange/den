import { randomBytes, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { statSettled } from "../shared/stat-settled.js";

export const EDGE_PROOF_HEADER = "x-den-edge-proof";

const PROOF_RE = /^[0-9a-f]{64}$/;

export const edgeProofFile = (edgeStateDir: string): string =>
  path.join(edgeStateDir, "den-edge-proof");

export function readEdgeProof(stateDir: string): string | null {
  try {
    const p = fs.readFileSync(edgeProofFile(stateDir), "utf8").trim();
    return PROOF_RE.test(p) ? p : null;
  } catch {
    return null;
  }
}

export const EDGE_PROOF_GENERATION = 2;

export const edgeProofGenerationFile = (edgeStateDir: string): string =>
  `${edgeProofFile(edgeStateDir)}.generation`;

export function proofIsCurrent(stateDir: string): boolean {
  try {
    const g = fs.readFileSync(edgeProofGenerationFile(stateDir), "utf8");
    return Number(g.trim()) >= EDGE_PROOF_GENERATION;
  } catch {
    return false;
  }
}

function writeProof(stateDir: string): string {
  return saveEdgeProof(stateDir, randomBytes(32).toString("hex"));
}

export function saveEdgeProof(stateDir: string, p: string): string {
  if (!PROOF_RE.test(p)) throw new Error("not an edge proof");
  if (readEdgeProof(stateDir) === p && proofIsCurrent(stateDir)) return p;
  const f = edgeProofFile(stateDir);
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  writeFileAtomic(f, p + "\n", { mode: 0o600 });
  writeFileAtomic(
    edgeProofGenerationFile(stateDir),
    `${EDGE_PROOF_GENERATION}\n`,
    { mode: 0o600 },
  );
  return p;
}

export function ensureEdgeProof(stateDir: string): string {
  const have = readEdgeProof(stateDir);
  return have && proofIsCurrent(stateDir) ? have : writeProof(stateDir);
}

export function rotateEdgeProof(stateDir: string): string {
  return writeProof(stateDir);
}

export function proofMatches(
  given: string | undefined,
  proof: string | null,
): boolean {
  if (!proof || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(proof);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const edgeTrustHeldFile = (edgeStateDir: string): string =>
  path.join(edgeStateDir, "edge-trust-held.json");

export function holdEdgeTrust(stateDir: string, reason: string): void {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  writeFileAtomic(
    edgeTrustHeldFile(stateDir),
    JSON.stringify({ reason, at: new Date().toISOString() }) + "\n",
    { mode: 0o600 },
  );
}

export function releaseEdgeTrust(stateDir: string): void {
  fs.rmSync(edgeTrustHeldFile(stateDir), { force: true });
}

export function edgeTrustHeld(stateDir: string): string | null {
  let text: string;
  try {
    text = fs.readFileSync(edgeTrustHeldFile(stateDir), "utf8");
  } catch {
    return null;
  }
  try {
    const r = (JSON.parse(text) as { reason?: unknown }).reason;
    return typeof r === "string" && r ? r : "held back";
  } catch {
    return "held back";
  }
}

interface ProofRequest {
  headers: Record<string, string | string[] | undefined>;
}

export function edgeProofChecker(
  dir: () => string | null,
): (req: ProofRequest) => boolean {
  const seen = new WeakMap<ProofRequest, boolean>();
  let cache: { key: string; proof: string | null; readAt: number } = {
    key: "",
    proof: null,
    readAt: 0,
  };
  const current = (): string | null => {
    const d = dir();
    if (!d) return null;
    if (fs.existsSync(edgeTrustHeldFile(d))) return null;
    let key: string;
    let changed: { mtimeMs: number; ctimeMs: number };
    try {
      const st = fs.statSync(edgeProofFile(d));
      key = `${d}:${st.ino}:${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
      changed = { mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs };
    } catch {
      return null;
    }
    try {
      const g = fs.statSync(edgeProofGenerationFile(d));
      key += `:${g.ino}:${g.mtimeMs}:${g.ctimeMs}:${g.size}`;
      changed = {
        mtimeMs: Math.max(changed.mtimeMs, g.mtimeMs),
        ctimeMs: Math.max(changed.ctimeMs, g.ctimeMs),
      };
    } catch {
      key += ":-";
    }
    if (key !== cache.key || !statSettled(changed, cache.readAt)) {
      const readAt = Date.now();
      cache = {
        key,
        proof: proofIsCurrent(d) ? readEdgeProof(d) : null,
        readAt,
      };
    }
    return cache.proof;
  };
  return (req) => {
    const known = seen.get(req);
    if (known !== undefined) return known;
    const h = req.headers[EDGE_PROOF_HEADER];
    delete req.headers[EDGE_PROOF_HEADER];
    const ok = typeof h === "string" && proofMatches(h, current());
    seen.set(req, ok);
    return ok;
  };
}
