import { execFile, execFileSync, execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { parse as parseYaml } from "yaml";

function devOpManifestPaths(repoPath: string): string[] {
  return [
    path.join(repoPath, ".opspec", "dev", "op.yml"),
    path.join(repoPath, ".opspec", "up", "op.yml"),
    path.join(repoPath, ".opspec", "local", "up", "op.yml"),
    path.join(repoPath, "apps", "backend", ".opspec", "up", "op.yml"),
    path.join(repoPath, "apps", "backend", ".opspec", "dev", "op.yml"),
  ];
}

function collectContainerNames(node: unknown, out: Set<string>): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectContainerNames(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const container = obj.container;
  if (container && typeof container === "object" && !Array.isArray(container)) {
    const name = (container as Record<string, unknown>).name;
    if (typeof name === "string" && name.trim()) out.add(name.trim());
  }
  for (const value of Object.values(obj)) collectContainerNames(value, out);
}

export function devOpContainerNames(repoPath: string): string[] {
  for (const manifestPath of devOpManifestPaths(repoPath)) {
    try {
      if (!fs.existsSync(manifestPath)) continue;
      const op = parseYaml(fs.readFileSync(manifestPath, "utf-8"));
      const names = new Set<string>();
      collectContainerNames(op, names);
      if (names.size > 0) return [...names];
    } catch {
      /* empty */
    }
  }
  return [];
}

let opctlAvailableCache: boolean | null = null;

export function isOpctlAvailable(): boolean {
  if (opctlAvailableCache !== null) return opctlAvailableCache;
  try {
    execSync("command -v opctl", { stdio: "ignore" });
    opctlAvailableCache = true;
  } catch {
    opctlAvailableCache = false;
  }
  return opctlAvailableCache;
}

const DOCKER_OPCTL_NAME = /^opctl_(.+)_([0-9a-f]{8})$/i;

export function isOpctlContainerFor(name: string, base: string): boolean {
  const prefix = `opctl_${base}_`;
  if (!name.startsWith(prefix)) return false;
  const suffix = name.slice(prefix.length);
  return suffix.length > 0 && !suffix.includes("_");
}

const COMPOSE_ROWS = [
  "ps",
  "--format",
  [
    "{{.Names}}",
    '{{.Label "com.docker.compose.project.working_dir"}}',
    '{{.Label "com.docker.compose.service"}}',
    '{{.Label "com.docker.compose.oneoff"}}',
    '{{.Label "den.stack.owner"}}',
  ].join("\t"),
];

export function runningDockerNames(): string[] {
  return execSync('docker ps --format "{{.Names}}"', {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 5_000,
  })
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

export function listRunningDockerOpctlContainers(): {
  name: string;
  base: string;
}[] {
  try {
    const rows: { name: string; base: string }[] = [];
    for (const name of runningDockerNames()) {
      const m = name.match(DOCKER_OPCTL_NAME);
      if (!m) continue;
      rows.push({ name, base: m[1] });
    }
    return rows;
  } catch {
    return [];
  }
}

export function listRunningOpctlContainers(): { name: string; base: string }[] {
  const byBase = new Map<string, { name: string; base: string }>();

  if (isOpctlAvailable()) {
    try {
      const out = execSync("opctl container ls", {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const lines = out.split("\n");
      const firstToken = lines[0]?.trim().split(/\s+/)[0];
      const body =
        firstToken === "NAME" || firstToken === "ID" ? lines.slice(1) : lines;
      for (const line of body) {
        const name = line.trim().split(/\s+/)[0];
        if (!name) continue;
        const base = name.replace(/-[0-9a-f]{8}$/i, "");
        byBase.set(base, { name, base });
      }
    } catch {
      /* empty */
    }
  }

  for (const c of listRunningDockerOpctlContainers()) {
    if (!byBase.has(c.base)) byBase.set(c.base, c);
  }
  return [...byBase.values()];
}

export function findConventionalContainer(
  repoName: string,
  repoPath?: string,
  subsystem?: string,
): string | null {
  let running: string[];
  try {
    running = runningDockerNames();
  } catch {
    return null;
  }
  return pickConventionalContainer(running, repoName, repoPath, subsystem);
}

export async function findConventionalContainerAsync(
  repoName: string,
  repoPath?: string,
  subsystem?: string,
): Promise<string | null> {
  const running = await runningDockerNamesAsync();
  return running
    ? pickConventionalContainer(running, repoName, repoPath, subsystem)
    : null;
}

export function pickConventionalContainer(
  running: readonly string[],
  repoName: string,
  repoPath?: string,
  subsystem?: string,
): string | null {
  const declared = repoPath ? devOpContainerNames(repoPath) : [];
  const candidates = [
    ...(subsystem
      ? declared.filter(
          (n) =>
            n === subsystem ||
            n === `${repoName}-${subsystem}` ||
            n.endsWith(`-${subsystem}`),
        )
      : []),
    repoName,
    ...(declared.length === 1 ? declared : []),
  ];
  for (const base of candidates) {
    const hit = running.find((n) => isOpctlContainerFor(n, base));
    if (hit) return hit;
  }
  return null;
}

export interface OpctlContainerInfo {
  names: string[];
  mountSources: string[];
  startedAt: Date | null;
}

export function inspectOpctlContainer(base: string): OpctlContainerInfo | null {
  try {
    const names = runningDockerNames().filter((n) =>
      isOpctlContainerFor(n, base),
    );
    if (names.length === 0) return null;

    const mountSources = new Set<string>();
    let startedAt: Date | null = null;
    for (const name of names) {
      const raw = execFileSync("docker", ["inspect", name], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 5_000,
      });
      const entry = (JSON.parse(raw) as unknown[])[0] as
        | {
            Mounts?: { Source?: unknown }[];
            State?: { StartedAt?: unknown };
          }
        | undefined;
      for (const m of entry?.Mounts ?? []) {
        if (typeof m.Source === "string" && m.Source)
          mountSources.add(m.Source);
      }
      const startedRaw = entry?.State?.StartedAt;
      const started =
        typeof startedRaw === "string" ? new Date(startedRaw) : null;
      if (started && !Number.isNaN(started.getTime())) {
        if (!startedAt || started < startedAt) startedAt = started;
      }
    }
    return { names, mountSources: [...mountSources], startedAt };
  } catch {
    return null;
  }
}

export function forceStopOpctlContainers(bases: string[]): {
  stopped: string[];
  failed: string[];
} {
  const stopped: string[] = [];
  const failed: string[] = [];
  if (bases.length === 0) return { stopped, failed };

  let running: string[];
  try {
    running = runningDockerNames();
  } catch {
    return { stopped, failed: [...bases] };
  }

  const names = running.filter((n) =>
    bases.some((base) => isOpctlContainerFor(n, base)),
  );
  for (const name of names) {
    try {
      execFileSync("docker", ["rm", "-f", name], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 30_000,
      });
      stopped.push(name);
    } catch {
      failed.push(name);
    }
  }
  return { stopped, failed };
}

export function diffSpawnedContainers(
  before: { base: string }[],
  after: { base: string }[],
): string[] {
  const had = new Set(before.map((c) => c.base));
  const fresh = new Set<string>();
  for (const c of after) if (!had.has(c.base)) fresh.add(c.base);
  return [...fresh];
}

function execOut(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { encoding: "utf-8", timeout: 5_000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => resolve(err ? null : stdout),
    );
  });
}

function shared<T>(run: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null;
  return () =>
    (inFlight ??= run().finally(() => {
      inFlight = null;
    }));
}

export async function isOpctlAvailableAsync(): Promise<boolean> {
  if (opctlAvailableCache !== null) return opctlAvailableCache;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    try {
      await fs.promises.access(path.join(dir, "opctl"), fs.constants.X_OK);
      return (opctlAvailableCache = true);
    } catch {
      /* empty */
    }
  }
  return (opctlAvailableCache = false);
}

export const runningDockerNamesAsync = shared(
  async (): Promise<string[] | null> => {
    const out = await execOut("docker", ["ps", "--format", "{{.Names}}"]);
    return out === null
      ? null
      : out
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
  },
);

export const listRunningOpctlContainersAsync = shared(
  async (): Promise<{ name: string; base: string }[]> => {
    const byBase = new Map<string, { name: string; base: string }>();
    const [opctlOut, dockerNames] = await Promise.all([
      isOpctlAvailableAsync().then((ok) =>
        ok ? execOut("opctl", ["container", "ls"]) : null,
      ),
      runningDockerNamesAsync(),
    ]);
    if (opctlOut !== null) {
      const lines = opctlOut.split("\n");
      const firstToken = lines[0]?.trim().split(/\s+/)[0];
      const body =
        firstToken === "NAME" || firstToken === "ID" ? lines.slice(1) : lines;
      for (const line of body) {
        const name = line.trim().split(/\s+/)[0];
        if (!name) continue;
        const base = name.replace(/-[0-9a-f]{8}$/i, "");
        byBase.set(base, { name, base });
      }
    }
    for (const name of dockerNames ?? []) {
      const m = name.match(DOCKER_OPCTL_NAME);
      if (m && !byBase.has(m[1])) byBase.set(m[1], { name, base: m[1] });
    }
    return [...byBase.values()];
  },
);

export const runningComposeRowsAsync = shared(
  async (): Promise<string[] | null> =>
    (await execOut("docker", COMPOSE_ROWS))?.split("\n") ?? null,
);

export function runningComposeRows(): string[] {
  return execFileSync("docker", COMPOSE_ROWS, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 5_000,
  }).split("\n");
}
