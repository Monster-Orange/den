import * as fs from "fs";
import { versionedNode } from "../shared/stable-node.js";

export interface NodeRow {
  what: "node";
  session: string;
  status: "ok" | "warn";
  code: string;
  detail?: string;
}

export interface NodePaths {
  server?: string | null;
  host?: string | null;
  jobs: { name: string; node: string | null }[];
}

export function readPlistNode(plist: string): string | null {
  let text: string;
  try {
    text = fs.readFileSync(plist, "utf8");
  } catch {
    return null;
  }
  const m =
    /<key>ProgramArguments<\/key>\s*<array>\s*<string>([^<]+)<\/string>/.exec(
      text,
    );
  return m ? m[1]!.trim() : null;
}

export function nodePathRow(
  np: NodePaths,
  cli: string,
  exists: (p: string) => boolean = fs.existsSync,
): NodeRow | null {
  const seen: { who: string; node: string }[] = [
    ...(np.server ? [{ who: "the web service", node: np.server }] : []),
    ...(np.host ? [{ who: "the terminal host", node: np.host }] : []),
    ...np.jobs.flatMap((j) =>
      j.node ? [{ who: `the ${j.name}`, node: j.node }] : [],
    ),
  ];
  const gone = seen.filter((s) => !exists(s.node));
  const versioned = seen.filter((s) => exists(s.node) && versionedNode(s.node));
  if (gone.length)
    return {
      what: "node",
      session: "gone",
      status: "warn",
      code: "node_path_gone",
      detail:
        gone.map((s) => `${s.who} runs ${s.node}, which is gone`).join("; ") +
        `. Fix: ${cli} service install rewrites the login items to Homebrew's opt/node path; the terminal host restarts onto it when no agent is mid-turn.`,
    };
  if (versioned.length)
    return {
      what: "node",
      session: "versioned",
      status: "warn",
      code: "node_path_versioned",
      detail:
        versioned
          .map(
            (s) => `${s.who} runs ${s.node}, a path that names a Node version`,
          )
          .join("; ") +
        `. A Node upgrade removes it and breaks what runs on it. Fix: ${cli} service install uses Homebrew's opt/node path; then restart Den.`,
    };
  return {
    what: "node",
    session: "stable",
    status: "ok",
    code: "node_path_stable",
  };
}
