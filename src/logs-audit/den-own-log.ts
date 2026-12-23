import { stripVTControlCharacters } from "util";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import type * as http from "http";

import { agentPrincipalOf } from "../sign-in/request-guard.js";
import { resolveServiceInProjects } from "../projects/environment-manager/service-in-projects.js";
import { readManifest } from "../projects/manifest/read-manifest.js";
import { redactSecrets } from "../secrets/redact.js";
import { getDistRoot, getEngineRoot, getStateDir } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { getServiceLogPath } from "../shared/process/spawn-streaming.js";
import { readUserConfig } from "../shared/den-config.js";
import {
  resolveHistorySource,
  searchSystemHistory,
  type SearchMatch,
  type SystemSearchResult,
} from "./log-history.js";
import { serverLogMaxBytes, serverLogPath } from "./server-log-file.js";
import { webLogPath } from "./web-log-file.js";

const READ_BYTES = 32 * 1024 * 1024;
const MAX_MATCHES = 200;
const CONTEXT = 2;

export type Stamp = string | null;

export function logReader(req: http.IncomingMessage, url: URL): Stamp {
  return (
    agentPrincipalOf(req)?.workspace ?? url.searchParams.get("only") ?? null
  );
}

export function terminalLine(session: string, throughEdge: boolean): string {
  const name = session.replace(/[^\x21-\x7e]/g, "?");
  return `  Terminal: input arrived for ${name}${throughEdge ? " through the edge" : ""}`;
}

export function taillogAsk(
  req: http.IncomingMessage,
  url: URL,
  lines: number,
): TailAsk {
  return {
    repo: url.searchParams.get("repo") ?? "",
    service: url.searchParams.get("service") ?? "",
    project: url.searchParams.get("workspace"),
    only: logReader(req, url),
    lines,
  };
}

interface TailAsk {
  repo: string;
  service: string;
  project: string | null;
  only: string | null;
  lines: number;
}

function stampedPath(stateDir: string): string {
  return path.join(stateDir, "logs", "server-stamped.jsonl");
}

export function stampedLogWriter(o: {
  stateDir: () => string;
  maxBytes: () => number;
}): (text: string, project: string | null) => void {
  return (text, project) => {
    try {
      const file = stampedPath(o.stateDir());
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const record = `${JSON.stringify({
        at: new Date().toISOString(),
        p: project,
        line: redactSecrets(stripVTControlCharacters(text)).replace(
          /[\p{Cc}\u2028\u2029]+/gu,
          " ",
        ),
      })}\n`;
      const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      if (size > 0 && size + Buffer.byteLength(record) > o.maxBytes())
        fs.renameSync(file, `${file}.1`);
      fs.appendFileSync(file, record, { mode: 0o600 });
    } catch {
      return;
    }
  };
}

export const stampLine = stampedLogWriter({
  stateDir: getStateDir,
  maxBytes: () => serverLogMaxBytes(readUserConfig()),
});

async function eachLine(
  file: string,
  take: (line: string) => void,
): Promise<boolean> {
  let size: number;
  try {
    size = fs.statSync(file).size;
  } catch {
    return false;
  }
  const start = Math.max(0, size - READ_BYTES);
  const rl = readline.createInterface({
    input: fs.createReadStream(file, { start }),
    crlfDelay: Infinity,
  });
  let cut = start > 0;
  for await (const line of rl) {
    if (cut) cut = false;
    else take(line);
  }
  return true;
}

function stampedRecord(
  raw: string,
): { at: string; p: string | null; line: string } | null {
  try {
    const r = JSON.parse(raw) as { at?: unknown; p?: unknown; line?: unknown };
    return typeof r.at === "string" &&
      typeof r.line === "string" &&
      (r.p === null || typeof r.p === "string")
      ? { at: r.at, p: r.p, line: r.line }
      : null;
  } catch {
    return null;
  }
}

export interface DenLog {
  lines: string[];
  withheld?: number;
  missing?: string[];
}

export async function readDenLog(o: {
  stateDir: string;
  cli: string;
  only: string | null;
}): Promise<DenLog> {
  const server = serverLogPath(o.stateDir);
  const raw = [`${server}.1`, server, webLogPath(o.stateDir, o.cli)];
  const stamped = stampedPath(o.stateDir);
  const looked = o.only === null ? raw : [...raw, stamped];
  const lines: string[] = [];
  const seen = new Set<string>();
  let found = false;
  if (o.only !== null)
    for (const file of [`${stamped}.1`, stamped])
      found =
        (await eachLine(file, (l) => {
          const r = stampedRecord(l);
          if (!r || (r.p !== null && r.p !== o.only)) return;
          lines.push(`${r.at} ${r.line}`);
          seen.add(r.line);
        })) || found;
  let withheld = 0;
  for (const file of raw)
    found =
      (await eachLine(file, (l) => {
        const line = redactSecrets(l);
        if (o.only === null) lines.push(line);
        else if (!seen.has(line.replace(/^\S+Z (warn|error) /, ""))) withheld++;
      })) || found;
  if (!found) return { lines: [], missing: looked };
  return o.only === null ? { lines } : { lines, withheld };
}

function missingText(missing: readonly string[]): string {
  return `no log of Den's own found; looked at ${missing.join(", ")}`;
}

function searchLines(lines: readonly string[], q: string): SearchMatch[] {
  const want = q.toLowerCase();
  const matches: SearchMatch[] = [];
  for (let i = 0; i < lines.length && matches.length <= MAX_MATCHES; i++) {
    if (!lines[i].toLowerCase().includes(want)) continue;
    matches.push({
      ts: /^\d{4}-\d\d-\d\dT[\d:.]+Z/.exec(lines[i])?.[0] ?? null,
      line: lines[i],
      context: lines.slice(i + 1, i + 1 + CONTEXT),
    });
  }
  return matches;
}

function packageName(dir: string): string | null {
  try {
    const p = JSON.parse(
      fs.readFileSync(path.join(dir, "package.json"), "utf-8"),
    ) as { name?: unknown };
    return typeof p.name === "string" ? p.name : null;
  } catch {
    return null;
  }
}

async function isDenItself(
  repo: string,
  service: string,
  env: string,
  project: string | null,
): Promise<boolean> {
  if (env !== "local" || repo !== service) return false;
  const found = resolveServiceInProjects(
    [`${repo}/${service}`, repo],
    project,
  ).resolved;
  if (!found) return false;
  const name = packageName(found.repoPath);
  if (
    name === null ||
    (name !== packageName(getEngineRoot()) &&
      name !== packageName(getDistRoot()))
  )
    return false;
  if (readManifest(found.repoPath)?.services?.[service]?.logs?.["local"])
    return false;
  if (fs.existsSync(getServiceLogPath(repo, service))) return false;
  const source = await resolveHistorySource(repo, service, env, project);
  return source.kind === "unsupported";
}

const ownLog = (only: string | null): Promise<DenLog> =>
  readDenLog({ stateDir: getStateDir(), cli: product().cli, only });

export async function searchLog(
  system: { repo: string; service: string },
  q: string,
  env: string,
  project: string | null,
  only: string | null,
): Promise<SystemSearchResult & { withheld?: number }> {
  if (!(await isDenItself(system.repo, system.service, env, project)))
    return searchSystemHistory(system, q, env, project);
  const log = await ownLog(only);
  const matches = searchLines(log.lines, q);
  return {
    system: `${system.repo}/${system.service}`,
    matches: matches.slice(-MAX_MATCHES),
    truncated: matches.length > MAX_MATCHES,
    ...(log.withheld === undefined ? {} : { withheld: log.withheld }),
    ...(log.missing ? { error: missingText(log.missing) } : {}),
  };
}

export async function tailDenLog(
  res: http.ServerResponse,
  o: TailAsk,
): Promise<boolean> {
  if (!(await isDenItself(o.repo, o.service, "local", o.project))) return false;
  const log = await ownLog(o.only);
  const out = log.missing
    ? [`── ${missingText(log.missing)} ──`]
    : log.lines.slice(-o.lines);
  if (log.withheld !== undefined)
    out.push(
      `── lines of other or unknown projects withheld: ${log.withheld} ──`,
    );
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "X-Accel-Buffering": "no",
  });
  for (const text of out)
    res.write(`data: ${JSON.stringify({ type: "line", text })}\n\n`);
  res.end();
  return true;
}
