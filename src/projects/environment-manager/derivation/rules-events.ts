
import type { AliasResolver } from "./alias.js";
import type { DerivedEdge, ScannedRepo } from "./types.js";
import { evidenceAt, isCommentedLine } from "./text.js";

const IAC_FILE = /\.py$/;
const SOURCE_BLOCK = /["']source["']\s*:\s*\[([^\]]*)\]/g;
const SOURCE_STRING = /["']([A-Za-z0-9_.-]+)["']/g;

export function deriveEventEdges(
  repo: ScannedRepo,
  alias: AliasResolver,
): DerivedEdge[] {
  const out: DerivedEdge[] = [];
  for (const file of repo.files) {
    if (!IAC_FILE.test(file.rel)) continue;
    for (const block of file.content.matchAll(SOURCE_BLOCK)) {
      const group = block[1];
      if (group.includes("prefix")) continue;
      if (isCommentedLine(file.content, block.index ?? 0)) continue;
      for (const src of group.matchAll(SOURCE_STRING)) {
        const producer = alias.resolve(src[1]);
        if (!producer || producer === repo.repoName) continue;
        out.push({
          from: producer,
          to: repo.repoName,
          kind: "event",
          blocking: "soft",
          signal: "event:eventbridge-rule",
          evidence: evidenceAt(file, block.index ?? 0),
          confidence: "high",
        });
      }
    }
  }
  return out;
}
