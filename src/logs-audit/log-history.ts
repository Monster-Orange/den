import * as fs from "fs";
import * as path from "path";
import { execFile, spawn } from "child_process";

import {
  findFolderContainerAsync,
  findNamedContainerAsync,
} from "../projects/environment-manager/service-container.js";
import { hasRunningOpctlContainers } from "../projects/environment-manager/service-runner.js";
import { resolveServiceInProjects } from "../projects/environment-manager/service-in-projects.js";
import { checkServiceHealth } from "../projects/environment-manager/health.js";
import { getServiceLogPath } from "../shared/process/spawn-streaming.js";
import { readManifest } from "../projects/manifest/read-manifest.js";
import {
  containerLook,
  type ContainerLook,
} from "../projects/environment-manager/compose-container.js";
import type { Environment, LogSource } from "../shared/types/index.js";
import { getStateDir } from "../shared/paths.js";

const HISTORY_DIR = path.join(getStateDir(), "history");

export type HistorySource =
  | { kind: "docker"; container: string }
  | { kind: "file"; path: string }
  | { kind: "unsupported"; reason: string; t?: ReasonWords };

export interface ReasonWords {
  key: string;
  vars?: Record<string, string>;
}

const SAFE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function isSafeServiceName(name: string): boolean {
  return SAFE_NAME_RE.test(name);
}

export function parseManifestDockerFilter(cmd: string): string | null {
  const m = cmd.match(/--filter[= ]['"]?((?:name|publish|expose)=[^'"\s]+)/);
  return m ? m[1] : null;
}

const LOGS_FLAG_RE =
  /^(-f|-t|--follow|--timestamps|--details|--(tail|since|until)=.*)$/;
const LOGS_VALUE_FLAGS = new Set(["-n", "--tail", "--since", "--until"]);

export function parseManifestDockerName(cmd: string): string | null {
  const words = shellWords(cmd);
  if (!words || words.includes("\0") || words[0] !== "docker") return null;
  let i = words[1] === "container" ? 2 : 1;
  if (words[i] !== "logs") return null;
  const names: string[] = [];
  for (i++; i < words.length; i++) {
    if (LOGS_VALUE_FLAGS.has(words[i])) i++;
    else if (!LOGS_FLAG_RE.test(words[i])) names.push(words[i]);
  }
  return names.length === 1 && SAFE_NAME_RE.test(names[0]) ? names[0] : null;
}

const COMPOSE_NAME_RE = /^[a-z0-9][a-z0-9_-]*$/;

function shellWords(cmd: string): string[] | null {
  const words: string[] = [];
  let cur: string | null = null;
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (c === quote) quote = null;
      else cur = (cur ?? "") + c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur ??= "";
    } else if (/\s/.test(c)) {
      if (cur !== null) words.push(cur);
      cur = null;
    } else if (";|&<>()`".includes(c)) {
      if (cur !== null) words.push(cur);
      cur = null;
      words.push("\0");
    } else {
      cur = (cur ?? "") + c;
    }
  }
  if (quote) return null;
  if (cur !== null) words.push(cur);
  return words;
}

const COMPOSE_GLOBAL_WITH_VALUE = new Set([
  "-f",
  "--file",
  "-p",
  "--project-name",
  "--project-directory",
  "--env-file",
  "--profile",
  "--ansi",
  "--progress",
  "--parallel",
]);
const COMPOSE_LOGS_WITH_VALUE = new Set([
  "-n",
  "--tail",
  "--since",
  "--until",
  "--index",
]);

function optionValue(
  words: string[],
  i: number,
  withValue: Set<string>,
): { name: string; value: string | null; next: number } | null {
  const w = words[i];
  if (!w.startsWith("-") || w === "-" || w === "--") return null;
  const eq = w.indexOf("=");
  if (eq > 0)
    return { name: w.slice(0, eq), value: w.slice(eq + 1), next: i + 1 };
  if (withValue.has(w))
    return { name: w, value: words[i + 1] ?? null, next: i + 2 };
  return { name: w, value: null, next: i + 1 };
}

export function composeProjectName(dir: string): string {
  return path
    .basename(dir)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/^[_-]+/, "");
}

export function parseManifestComposeLogs(
  cmd: string,
  cwd: string,
): { project: string; service: string } | null {
  const words = shellWords(cmd);
  if (!words) return null;
  const env: Record<string, string> = {};
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) {
    const eq = words[i].indexOf("=");
    env[words[i].slice(0, eq)] = words[i].slice(eq + 1);
    i++;
  }
  if (words[i] === "docker" && words[i + 1] === "compose") i += 2;
  else if (words[i] === "docker-compose") i += 1;
  else return null;
  let project: string | null = null;
  let projectDir: string | null = null;
  let firstFile: string | null = null;
  while (i < words.length && words[i] !== "logs") {
    const o = optionValue(words, i, COMPOSE_GLOBAL_WITH_VALUE);
    if (!o) return null;
    if (COMPOSE_GLOBAL_WITH_VALUE.has(o.name) && o.value === null) return null;
    if (o.name === "-p" || o.name === "--project-name") project = o.value;
    else if (o.name === "--project-directory") projectDir = o.value;
    else if ((o.name === "-f" || o.name === "--file") && firstFile === null)
      firstFile = o.value;
    i = o.next;
  }
  if (words[i] !== "logs") return null;
  i++;
  const services: string[] = [];
  let operands = false;
  while (i < words.length && words[i] !== "\0") {
    if (!operands && words[i] === "--") {
      operands = true;
      i++;
      continue;
    }
    const o = operands ? null : optionValue(words, i, COMPOSE_LOGS_WITH_VALUE);
    if (o) {
      i = o.next;
      continue;
    }
    services.push(words[i]);
    i++;
  }
  if (services.length !== 1) return null;
  project ??=
    env.COMPOSE_PROJECT_NAME ??
    composeProjectName(
      path.resolve(
        cwd,
        projectDir ?? (firstFile ? path.dirname(firstFile) : "."),
      ),
    );
  const service = services[0];
  if (!COMPOSE_NAME_RE.test(project) || !COMPOSE_NAME_RE.test(service))
    return null;
  return { project, service };
}

function firstDockerName(...filters: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "docker",
      [
        "ps",
        ...filters.flatMap((f) => ["--filter", f]),
        "--format",
        "{{.Names}}",
      ],
      { encoding: "utf-8", timeout: 5_000 },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve(
          (stdout ?? "")
            .split("\n")
            .map((l) => l.trim())
            .find(Boolean) ?? null,
        );
      },
    );
  });
}

export async function resolveHistorySource(
  repoName: string,
  svcName: string,
  env: string,
  workspace?: string | null,
): Promise<HistorySource> {
  if (!isSafeServiceName(repoName) || !isSafeServiceName(svcName)) {
    return {
      kind: "unsupported",
      reason: "invalid repo/service name",
      t: { key: "lg.why.badName" },
    };
  }

  if (env !== "local") {
    return {
      kind: "unsupported",
      reason: `history for env "${env}" is not supported yet (local only)`,
      t: { key: "lg.why.notLocal", vars: { env } },
    };
  }

  const found = resolveServiceInProjects(
    [`${repoName}/${svcName}`, repoName],
    workspace,
  );
  if (found.error)
    return {
      kind: "unsupported",
      reason: found.error,
      t: { key: "lg.why.noProject", vars: { name: `${repoName}/${svcName}` } },
    };
  const repoPath = found.resolved?.repoPath;

  const conventional = await findNamedContainerAsync(
    repoName,
    repoPath,
    svcName,
    workspace,
  );
  if (conventional) return { kind: "docker", container: conventional };

  const manifest = repoPath ? readManifest(repoPath) : null;
  const logSource = manifest?.services?.[svcName]?.logs?.["local"] as
    | LogSource
    | undefined;
  if (logSource?.type === "shell" && logSource.cmd) {
    const filter = parseManifestDockerFilter(logSource.cmd);
    if (filter) {
      const name = await firstDockerName(filter);
      if (name) return { kind: "docker", container: name };
    }
    const compose = repoPath
      ? parseManifestComposeLogs(logSource.cmd, repoPath)
      : null;
    if (compose) {
      const name = await firstDockerName(
        `label=com.docker.compose.project=${compose.project}`,
        `label=com.docker.compose.service=${compose.service}`,
      );
      if (name) return { kind: "docker", container: name };
    }
    const named = parseManifestDockerName(logSource.cmd);
    if (named) {
      const name = await firstDockerName(`name=^${named}$`);
      if (name) return { kind: "docker", container: name };
    }
  }

  const folder = await findFolderContainerAsync(
    repoName,
    repoPath,
    svcName,
    workspace,
  );
  if (folder) return { kind: "docker", container: folder };

  const daemonPath = getServiceLogPath(repoName, svcName);
  if (fs.existsSync(daemonPath)) return { kind: "file", path: daemonPath };

  return {
    kind: "unsupported",
    reason: `no running container or daemon log found for ${repoName}/${svcName}`,
    t: { key: "lg.why.noSource", vars: { name: `${repoName}/${svcName}` } },
  };
}

export async function ensureSnapshot(
  source: HistorySource,
): Promise<string | null> {
  if (source.kind === "file") return source.path;
  if (source.kind !== "docker") return null;

  const snapPath = path.join(HISTORY_DIR, `${source.container}.log`);
  if (fs.existsSync(snapPath)) return snapPath;
  const running = snapshotsInFlight.get(snapPath);
  if (running) return running;
  const made = dumpDockerLogs(source.container, snapPath).finally(() =>
    snapshotsInFlight.delete(snapPath),
  );
  snapshotsInFlight.set(snapPath, made);
  return made;
}

const snapshotsInFlight = new Map<string, Promise<string | null>>();

function dumpDockerLogs(
  container: string,
  snapPath: string,
): Promise<string | null> {
  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  const tmp = `${snapPath}.tmp`;
  const fd = fs.openSync(tmp, "w");
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        fs.closeSync(fd);
        if (ok) {
          fs.renameSync(tmp, snapPath);
          return resolve(snapPath);
        }
      } catch {
        /* empty */
      }
      fs.rmSync(tmp, { force: true });
      resolve(null);
    };
    const child = spawn("docker", ["logs", "--timestamps", container], {
      stdio: ["ignore", fd, fd],
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
  });
}

export async function pruneDeadSnapshots(): Promise<number> {
  let removed = 0;
  const began = Date.now();
  let entries: string[];
  try {
    entries = fs.readdirSync(HISTORY_DIR);
  } catch {
    return 0;
  }
  const names = await new Promise<string | null>((resolve) =>
    execFile(
      "docker",
      ["ps", "-a", "--format", "{{.Names}}"],
      { encoding: "utf-8", timeout: 10_000 },
      (err, stdout) => resolve(err ? null : (stdout ?? "")),
    ),
  );
  if (names === null) return 0;
  const alive = new Set(
    names
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );
  for (const entry of entries) {
    if (!entry.endsWith(".log")) continue;
    if (!alive.has(entry.slice(0, -4))) {
      const file = path.join(HISTORY_DIR, entry);
      try {
        if (!(fs.statSync(file).mtimeMs < began)) continue;
      } catch {
        continue;
      }
      try {
        fs.rmSync(file, { force: true });
        removed++;
      } catch {
        /* empty */
      }
    }
  }
  return removed;
}

export interface HistoryPage {
  lines: string[];
  cursor: string;
  atStart: boolean;
}

const DEFAULT_BLOCK = 256 * 1024;

const MAX_CARRY = 64 * 1024 * 1024;

export function readPageBefore(
  filePath: string,
  cursor: string | null,
  limit: number,
  blockSize: number = DEFAULT_BLOCK,
): HistoryPage {
  const fd = fs.openSync(filePath, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const end = cursor ? Math.min(parseInt(cursor, 10) || 0, size) : size;
    if (end <= 0 || limit <= 0)
      return { lines: [], cursor: "0", atStart: true };

    const lastByte = Buffer.alloc(1);
    fs.readSync(fd, lastByte, 0, 1, end - 1);
    const logicalEnd = lastByte[0] === 0x0a ? end - 1 : end;
    if (logicalEnd <= 0) return { lines: [], cursor: "0", atStart: true };

    let pos = logicalEnd;
    let carry = Buffer.alloc(0);
    let newlines = 0;
    while (pos > 0 && newlines < limit && carry.length < MAX_CARRY) {
      const readStart = Math.max(0, pos - blockSize);
      const buf = Buffer.alloc(pos - readStart);
      fs.readSync(fd, buf, 0, buf.length, readStart);
      carry = Buffer.concat([buf, carry]);
      pos = readStart;
      newlines = 0;
      for (const b of carry) if (b === 0x0a) newlines++;
    }

    const segs = carry.toString("utf-8").split("\n");
    let lines: string[];
    if (pos === 0 && segs.length <= limit) {
      lines = segs;
    } else if (pos > 0 && segs.length <= limit) {
      return {
        lines: [
          "… [oversized line truncated by history pager] …",
          ...segs.slice(1).map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l)),
        ],
        cursor: String(pos),
        atStart: false,
      };
    } else {
      lines = segs.slice(-limit);
    }
    const startOffset =
      logicalEnd - Buffer.byteLength(lines.join("\n"), "utf-8");
    return {
      lines: lines.map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l)),
      cursor: String(startOffset),
      atStart: startOffset === 0,
    };
  } finally {
    fs.closeSync(fd);
  }
}

export interface SearchMatch {
  ts: string | null;
  line: string;
  context: string[];
}

export interface SystemSearchResult {
  system: string;
  matches: SearchMatch[];
  truncated: boolean;
  error?: string;
  t?: ReasonWords;
  skipped?: boolean;
  looked?: ContainerLook;
}

const TS_PREFIX = /^(\d{4}-\d{2}-\d{2}T\S+Z)\s?/;

function splitTs(raw: string): { ts: string | null; line: string } {
  const m = raw.match(TS_PREFIX);
  return m
    ? { ts: m[1], line: raw.slice(m[0].length) }
    : { ts: null, line: raw };
}

export function parseGrepOutput(
  out: string,
  maxMatches: number,
): { matches: SearchMatch[]; truncated: boolean } {
  const matches: SearchMatch[] = [];
  let current: SearchMatch | null = null;
  let truncated = false;
  for (let raw of out.split("\n")) {
    if (raw.endsWith("\r")) raw = raw.slice(0, -1);
    if (!raw || raw === "--") {
      current = null;
      continue;
    }
    const m = raw.match(/^(\d+)([:-])(.*)$/);
    if (!m) continue;
    const [, , sep, rest] = m;
    const { ts, line } = splitTs(rest);
    if (sep === ":") {
      if (matches.length >= maxMatches) {
        truncated = true;
        break;
      }
      current = { ts, line, context: [] };
      matches.push(current);
    } else if (current) {
      current.context.push(line);
    } else if (matches.length < maxMatches) {
      current = null;
    }
  }
  return { matches, truncated };
}

const MAX_MATCHES_PER_SYSTEM = 200;

export async function searchSystemHistory(
  system: { repo: string; service: string },
  q: string,
  env: string,
  workspace?: string | null,
): Promise<SystemSearchResult> {
  const label = `${system.repo}/${system.service}`;
  const source = await resolveHistorySource(
    system.repo,
    system.service,
    env,
    workspace,
  );
  const lookedFor = (): ContainerLook => {
    const found = resolveServiceInProjects(
      [`${system.repo}/${system.service}`, system.repo],
      workspace,
    );
    return containerLook(system.repo, found.resolved?.repoPath, system.service);
  };
  if (source.kind === "unsupported") {
    return {
      ...(source.t?.key === "lg.why.noSource" ? { looked: lookedFor() } : {}),
      system: label,
      matches: [],
      truncated: false,
      error: source.reason,
      ...(source.t ? { t: source.t } : {}),
    };
  }

  if (source.kind === "file") {
    const { resolved } = resolveServiceInProjects(
      [`${system.repo}/${system.service}`, system.repo],
      workspace,
    );
    const running =
      resolved !== null &&
      (hasRunningOpctlContainers(resolved) ||
        (await checkServiceHealth(resolved, env as Environment)).health ===
          "ok");
    if (!running) {
      return {
        system: label,
        matches: [],
        truncated: false,
        skipped: true,
        looked: lookedFor(),
      };
    }
  }

  const file = await ensureSnapshot(source);
  if (!file) {
    return {
      system: label,
      matches: [],
      truncated: false,
      error: "could not snapshot container log",
      t: { key: "lg.why.noSnapshot" },
    };
  }

  return new Promise((resolve) => {
    execFile(
      "grep",
      [
        "-inF",
        "-m",
        String(MAX_MATCHES_PER_SYSTEM + 1),
        "-C",
        "2",
        "--",
        q,
        file,
      ],
      { maxBuffer: 10 * 1024 * 1024, timeout: 30_000 },
      (err, stdout) => {
        if (err && (err as { code?: number }).code !== 1 && !stdout) {
          resolve({
            system: label,
            matches: [],
            truncated: false,
            error: err.message.slice(0, 200),
          });
          return;
        }
        const { matches, truncated } = parseGrepOutput(
          stdout ?? "",
          MAX_MATCHES_PER_SYSTEM,
        );
        const looked =
          source.kind === "file" && !matches.length
            ? { looked: lookedFor() }
            : {};
        resolve({ system: label, matches, truncated, ...looked });
      },
    );
  });
}

export function tailArgv(file: string, lines: number): [string, string[]] {
  return ["tail", ["-F", "-n", String(lines), file]];
}

export function pruneDeadSnapshotsAtStart(log: (line: string) => void): void {
  void pruneDeadSnapshots()
    .then((n) => {
      if (n > 0) log(`Pruned ${n} orphaned log-history snapshot(s)`);
    })
    .catch((e: unknown) =>
      log(`Log-history snapshot prune failed: ${String(e)}`),
    );
}
