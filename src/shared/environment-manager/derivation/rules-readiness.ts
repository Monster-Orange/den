
import type { AliasResolver } from "./alias.js";
import type { DerivedEdge, ScannedRepo } from "./types.js";
import { evidenceAt } from "./text.js";

const HANDLER_FILE = /(readyz|healthz|health_router|(^|\/)health\.go$)/;
const TOKEN = /[A-Za-z][A-Za-z0-9_.-]+/g;
const URL_HOST = /https?:\/\/([a-z0-9][a-z0-9.-]*)/g;
const MULTI_SEGMENT = /[-._]/;

function commentStart(line: string): number {
  let slashes = line.indexOf("//");
  while (slashes > 0 && line[slashes - 1] === ":") {
    slashes = line.indexOf("//", slashes + 1);
  }
  const hash = line.indexOf("#");
  if (slashes === -1) return hash;
  if (hash === -1) return slashes;
  return Math.min(slashes, hash);
}

function blankComments(content: string): string {
  return content
    .split("\n")
    .map((line) => {
      const cut = commentStart(line);
      return cut === -1
        ? line
        : line.slice(0, cut) + " ".repeat(line.length - cut);
    })
    .join("\n");
}

export function deriveReadinessEdges(
  repo: ScannedRepo,
  alias: AliasResolver,
): DerivedEdge[] {
  const out: DerivedEdge[] = [];
  const seen = new Set<string>();
  for (const file of repo.files) {
    if (!HANDLER_FILE.test(file.rel)) continue;
    const code = blankComments(file.content);
    const emit = (token: string, index: number): void => {
      const to = alias.resolve(token);
      if (!to || to === repo.repoName || to === alias.infraRepo || seen.has(to))
        return;
      seen.add(to);
      out.push({
        from: repo.repoName,
        to,
        kind: "http",
        blocking: "hard",
        signal: "readiness-probe",
        evidence: evidenceAt(file, index),
        confidence: "high",
      });
    };
    for (const m of code.matchAll(URL_HOST)) {
      emit(m[1].split(/[.:]/)[0], m.index ?? 0);
    }
    for (const m of code.matchAll(TOKEN)) {
      if (MULTI_SEGMENT.test(m[0])) emit(m[0], m.index ?? 0);
    }
  }
  return out;
}
