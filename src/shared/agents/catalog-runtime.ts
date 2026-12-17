import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { configuredRuntimeBin } from "../den-config.js";
import { entryDirs, type CatalogEntry } from "./catalog.js";
import { buildSkillsHome } from "./skills-home.js";
import { hubSkillWarnings } from "./skill-launch.js";
import { binListsFlag } from "./flag-support.js";
import {
  LaunchError,
  type DetectOptions,
  type LaunchInput,
  type LaunchOutput,
  type Runtime,
  type RuntimeDetect,
} from "./runtime.js";
import {
  locateRuntime,
  parseVersion,
  systemBinDirs,
  versionOutput,
  type RuntimeFind,
} from "./runtime-search.js";

export function catalogFind(e: CatalogEntry): RuntimeFind {
  return {
    bins: e.bins,
    dirs: (home, env) => entryDirs(e, home, env, systemBinDirs),
    versionArgs: e.version.args,
  };
}

export function detectEntry(
  e: CatalogEntry,
  find: RuntimeFind,
  env: NodeJS.ProcessEnv,
  opts: DetectOptions,
): RuntimeDetect {
  const setting =
    opts.bin === undefined ? configuredRuntimeBin(e.id) : opts.bin;
  const found = locateRuntime(e.id, find, env, setting);
  if (!found.available || !found.path)
    return {
      available: false,
      why: found.why ?? `${e.bins.join(" or ")} not found`,
      ...(found.source ? { source: found.source } : {}),
      searched: found.searched,
    };
  return {
    available: true,
    path: found.path,
    ...(found.source ? { source: found.source } : {}),
    ...(found.quarantined ? { quarantined: true as const } : {}),
    ...(found.others ? { others: found.others } : {}),
    searched: found.searched,
  };
}

export function launchArgv(e: CatalogEntry, bin: string): string[] {
  return e.launch.argv.map((a) => a.split("{bin}").join(bin));
}

interface SkillsHomeKind {
  env: string;
  folder: string;
  nested: boolean;
}

const SKILLS_HOMES: Record<string, SkillsHomeKind> = {
  codex: { env: "CODEX_HOME", folder: ".codex", nested: false },
  gemini: { env: "GEMINI_CLI_HOME", folder: ".gemini", nested: true },
};

function skillsHomeEnv(
  e: CatalogEntry,
  input: LaunchInput,
): Record<string, string> {
  const kind = SKILLS_HOMES[e.id];
  const hub = input.hubSkills?.plugins ?? [];
  if (!kind || !(input.skillPacks?.length || hub.length)) return {};
  const base = input.env[kind.env] || "";
  const personDir = kind.nested
    ? path.join(base || input.env.HOME || os.homedir(), kind.folder)
    : base || path.join(input.env.HOME || os.homedir(), kind.folder);
  const root = path.join(input.filesDir, `${e.id}-home`);
  const built = buildSkillsHome({
    home: kind.nested ? path.join(root, kind.folder) : root,
    personDir,
    packDirs: [
      ...(input.skillPacks ?? []).map((p) => p.dir),
      ...hub.map((p) => path.join(p.dir, "skills")),
    ],
  });
  return built ? { [kind.env]: root } : {};
}

const PLUGIN_DIR_RUNTIMES: readonly string[] = ["grok"];

const PLUGIN_DIR_FLAG = "--plugin-dir";

function pluginDirArgs(
  e: CatalogEntry,
  input: LaunchInput,
  bin: string,
): { args: string[]; warnings: string[] } {
  const packs = [
    ...(input.skillPacks ?? []),
    ...(input.hubSkills?.plugins ?? []),
  ];
  if (!PLUGIN_DIR_RUNTIMES.includes(e.id) || !packs.length)
    return { args: [], warnings: [] };
  if (!binListsFlag(bin, PLUGIN_DIR_FLAG, input.env))
    return {
      args: [],
      warnings: [
        `${e.name} does not list ${PLUGIN_DIR_FLAG}, so skill packs are not used`,
      ],
    };
  return {
    args: packs.flatMap((p) => [PLUGIN_DIR_FLAG, p.dir]),
    warnings: [],
  };
}

export function catalogRuntime(e: CatalogEntry): Runtime {
  const find = catalogFind(e);
  const detect = (
    env: NodeJS.ProcessEnv = process.env,
    opts: DetectOptions = {},
  ) => detectEntry(e, find, env, opts);
  return {
    id: e.id,
    label: e.name,
    vendor: e.vendor,
    catalog: e,
    find,
    denTools: false,
    detect,
    launch(input): LaunchOutput {
      let bin = input.bin;
      if (!bin) {
        const d = detect(input.env);
        if (!d.available || !d.path)
          throw new LaunchError(`${e.id}: ${d.why ?? "not found"}`);
        bin = d.path;
      }
      const plugins = pluginDirArgs(e, input, bin);
      return {
        argv: [...launchArgv(e, bin), ...plugins.args],
        env: skillsHomeEnv(e, input),
        warnings: [
          ...hubSkillWarnings(input),
          ...plugins.warnings,
          `${e.name} runs as its own CLI in ${input.worktree}: Den's tools (MCP) and permission modes are coming for it`,
        ],
      };
    },
    approvals: "terminal",
    scrubEnv: [],
    inputPrompt: undefined,
    ...(e.signIn ? { signInTokenEnv: e.signIn.env } : {}),
  };
}

function packageOf(real: string): string | undefined {
  for (let dir = path.dirname(real), i = 0; i < 8; i++) {
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(dir, "package.json"), "utf-8"),
      ) as { name?: unknown };
      if (typeof pkg.name === "string") return pkg.name;
    } catch {
      /* empty */
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return undefined;
}

export type BinCheck =
  | { ok: true; path: string; version: string }
  | { ok: false; why: string };

export async function checkRuntimeBin(
  e: CatalogEntry,
  bin: string,
  env: NodeJS.ProcessEnv,
): Promise<BinCheck> {
  const p = bin.trim();
  const shown = p.replace(/[^\x20-\x7e]/g, "?").slice(0, 200);
  if (!path.isAbsolute(p))
    return { ok: false, why: `"${shown}" is not an absolute path` };
  let real: string;
  try {
    const st = fs.statSync(p);
    fs.accessSync(p, fs.constants.X_OK);
    if (!st.isFile()) throw new Error("not a file");
    real = fs.realpathSync(p);
  } catch {
    return { ok: false, why: `${shown} is not an executable file` };
  }
  const cmd = `${path.basename(p)} ${e.version.args.join(" ")}`;
  const r = await versionOutput(p, e.version.args, env);
  if (r.quarantined)
    return {
      ok: false,
      why: `${shown} is quarantined, not run (macOS com.apple.quarantine): pick another copy, or run it once yourself to clear it`,
    };
  if (!r.ok) return { ok: false, why: `\`${cmd}\` failed: not ${e.name}` };
  const version = parseVersion(r.out);
  if (!version)
    return { ok: false, why: `\`${cmd}\` printed no version: not ${e.name}` };
  const idn = e.version.identity;
  const home = env.HOME && path.isAbsolute(env.HOME) ? env.HOME : undefined;
  const under = (idn.realpath_under ?? []).flatMap((d) =>
    d.startsWith("~/") ? (home ? [path.join(home, d.slice(2))] : []) : [d],
  );
  const named =
    (idn.output !== undefined && new RegExp(idn.output, "i").test(r.out)) ||
    (idn.package !== undefined && packageOf(real) === idn.package) ||
    under.some((d) => real === d || real.startsWith(d + path.sep));
  if (!named)
    return {
      ok: false,
      why: `${shown} is not ${e.name}: its version output, package and location don't name it`,
    };
  return { ok: true, path: p, version };
}
