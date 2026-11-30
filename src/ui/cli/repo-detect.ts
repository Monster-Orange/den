import * as fs from "fs";
import * as path from "path";
import { listMakeTargets } from "../../shared/environment-manager/make-targets.js";

export const COMPOSE_FILES = [
  "compose.yaml",
  "compose.yml",
  "docker-compose.yaml",
  "docker-compose.yml",
] as const;

export const NO_RUN_CHOICE = "it runs nothing";

export function isNoRunChoice(run: string | undefined): boolean {
  return run?.trim().toLowerCase() === NO_RUN_CHOICE;
}

export interface DetectedCommands {
  source: "make" | "compose" | "package.json" | "--run";
  up: string;
  down?: string;
  setup?: string;
  restart?: string;
  test?: string;
  composeFile?: string;
}

export type Detection =
  | { decided: true; commands: DetectedCommands }
  | {
      decided: false;
      ask: string;
      choices: string[];
    };

function readScripts(repoPath: string): Record<string, string> {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(repoPath, "package.json"), "utf-8"),
    ) as { scripts?: Record<string, unknown> };
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(pkg.scripts ?? {}))
      if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export function composeFileOf(repoPath: string): string | undefined {
  return COMPOSE_FILES.find((f) => fs.existsSync(path.join(repoPath, f)));
}

function testCommandOf(
  make: ReadonlySet<string>,
  scripts: Record<string, string>,
): string | undefined {
  return make.has("test")
    ? "make test"
    : scripts.test && !/no test specified/.test(scripts.test)
      ? "npm test"
      : undefined;
}

export function detectTestCommand(repoPath: string): string | undefined {
  return testCommandOf(
    new Set(listMakeTargets(repoPath).targets),
    readScripts(repoPath),
  );
}

export function detectRunCommands(
  repoPath: string,
  opts: { run?: string; down?: string } = {},
): Detection {
  const make = new Set(listMakeTargets(repoPath).targets);
  const scripts = readScripts(repoPath);
  const composeFile = composeFileOf(repoPath);
  const test = testCommandOf(make, scripts);
  const withExtras = (c: DetectedCommands): DetectedCommands => ({
    ...c,
    ...(test ? { test } : {}),
    ...(composeFile ? { composeFile } : {}),
  });

  if (opts.run?.trim()) {
    return {
      decided: true,
      commands: withExtras({
        source: "--run",
        up: opts.run.trim(),
        ...(opts.down?.trim()
          ? { down: opts.down.trim() }
          : make.has("down")
            ? { down: "make down" }
            : {}),
      }),
    };
  }

  if (make.has("up")) {
    const c: DetectedCommands = { source: "make", up: "make up" };
    for (const t of ["down", "setup", "restart"] as const)
      if (make.has(t)) c[t] = `make ${t}`;
    return { decided: true, commands: withExtras(c) };
  }

  const candidates: DetectedCommands[] = [];
  if (composeFile)
    candidates.push({
      source: "compose",
      up: `docker compose -f ${composeFile} up -d`,
      down: `docker compose -f ${composeFile} down`,
    });
  if (scripts.dev)
    candidates.push({ source: "package.json", up: "npm run dev" });
  else if (scripts.start)
    candidates.push({ source: "package.json", up: "npm start" });

  if (candidates.length === 1)
    return { decided: true, commands: withExtras(candidates[0]) };
  const starts = candidates.map((c) => c.up);
  return {
    decided: false,
    ask:
      starts.length > 0
        ? `This repo can start in ${starts.length} ways. Which one do you use to run it locally? Or does it run nothing (config, docs, shared CI)?`
        : "How do you usually start this repo locally? (the command you type in its folder) Or does it run nothing (config, docs, rulesets, shared CI)?",
    choices: [...starts, NO_RUN_CHOICE],
  };
}

export function needsDocker(manifest: unknown, repoPath?: string): boolean {
  const m = (manifest ?? {}) as {
    compose?: unknown;
    services?: Record<string, { commands?: Record<string, unknown> }>;
  };
  if (m.compose) return true;
  for (const svc of Object.values(m.services ?? {}))
    for (const env of Object.values(svc?.commands ?? {}))
      for (const cmd of Object.values((env ?? {}) as Record<string, unknown>)) {
        const text =
          typeof cmd === "string"
            ? cmd
            : ((cmd as { cmd?: string } | null)?.cmd ?? "");
        if (/\bdocker(-compose)?\b/.test(text)) return true;
      }
  return repoPath ? composeFileOf(repoPath) !== undefined : false;
}

const DEV_SERVER_PORTS: ReadonlyArray<[RegExp, number]> = [
  [/^next(\s+dev)?\b/, 3000],
  [/^(vite|vite\s+dev|vite\s+serve)\b/, 5173],
  [/^(nuxt|nuxi)\s+dev\b/, 3000],
  [/^react-scripts\s+start\b/, 3000],
  [/^ng\s+serve\b/, 4200],
  [/^gatsby\s+develop\b/, 8000],
  [/^remix\s+vite:dev\b/, 5173],
  [/^webpack(-dev-server|\s+serve)\b/, 8080],
];

function explicitPort(cmd: string): number | undefined {
  const m =
    /(?:^|\s)--port[=\s]+(\d{2,5})\b/.exec(cmd) ??
    /(?:^|\s)-p\s+(\d{2,5})\b/.exec(cmd) ??
    /(?:^|\s)PORT=(\d{2,5})\b/.exec(cmd);
  const n = m ? Number(m[1]) : NaN;
  return n > 0 && n < 65536 ? n : undefined;
}

export function detectDevPort(
  repoPath: string,
  c: Pick<DetectedCommands, "up">,
): number | undefined {
  const scripts = readScripts(repoPath);
  const m = /^npm\s+(?:run\s+(\S+)|(start))$/.exec(c.up.trim());
  const script = m ? scripts[m[1] ?? "start"] : c.up;
  if (!script) return undefined;
  const own = explicitPort(script);
  if (own) return own;
  const tool = script
    .trim()
    .replace(/^(?:[A-Z_][A-Z0-9_]*=\S*\s+)+/, "")
    .replace(/^npx\s+(?:--yes\s+)?/, "");
  return DEV_SERVER_PORTS.find(([re]) => re.test(tool))?.[1];
}

export function draftHealthUrl(
  repoPath: string,
  c: Pick<DetectedCommands, "up">,
): string | undefined {
  const port = detectDevPort(repoPath, c);
  // eslint-disable-next-line no-restricted-syntax -- a repo's own dev server, as its config names it, not Den's
  return port ? `http://localhost:${port}/` : undefined;
}

export function sidecarManifest(
  name: string,
  c: DetectedCommands,
  health?: string,
): Record<string, unknown> {
  const local: Record<string, string> = { up: c.up };
  if (c.down) local.down = c.down;
  if (c.setup) local.setup = c.setup;
  if (c.restart) local.restart = c.restart;
  return {
    version: 1,
    name,
    services: {
      [name]: {
        commands: { local },
        ...(health ? { health: { local: { url: health } } } : {}),
      },
    },
    ...(c.test ? { tests: { unit: { cmd: c.test } } } : {}),
  };
}

export function noServicesManifest(
  name: string,
  test?: string,
): Record<string, unknown> {
  return {
    version: 1,
    name,
    services: {},
    ...(test ? { tests: { unit: { cmd: test } } } : {}),
  };
}

export function repoNameFrom(spec: string): string {
  const leaf =
    spec
      .replace(/[/\\]+$/, "")
      .replace(/\.git$/, "")
      .split(/[/:\\]/)
      .pop() ?? "";
  return leaf;
}
