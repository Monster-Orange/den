import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { suggestedProjectName } from "./legacy-default.js";
import { product } from "../shared/product.js";
import { getDistRoot, getInvokeCwd } from "../shared/paths.js";
import {
  heldManifestPath,
  heldManifestsDir,
  originRepoName,
  readManifest,
  repoManifestPath,
} from "./manifest/read-manifest.js";
import { formatManifestYaml } from "./init.js";
import {
  DEN_SERVICES_DIR,
  getFocusedWorkspaceName,
  readWorkspacesFile,
  writeWorkspacesFile,
} from "./environment-manager/workspaces.js";
import {
  resolveWorkspaceKey,
  workspaceNameRefusal,
  workspaceSlug,
} from "./workspace-name.js";
import { reservedWorkspaceError } from "../shared/agents/server-agent.js";
import {
  readCatalog,
  upsertCatalogEntry,
} from "./environment-manager/catalog.js";
import {
  isGitRemote,
  isSafeRemote,
  redactRemote,
} from "./environment-manager/git-remote.js";
import { ensureManagedServiceClone } from "./environment-manager/workspace-manager.js";
import {
  getGitHubCoords,
  parseGitHubOwnerRepo,
} from "../gate/smoke/git-remote.js";
import {
  detectRunCommands,
  detectTestCommand,
  draftHealthUrl,
  isNoRunChoice,
  noServicesManifest,
  repoNameFrom,
  sidecarManifest,
  type DetectedCommands,
} from "./repo-detect.js";
import { printJson, quietStdout } from "../shared/cli/json-out.js";

export interface RepoAddArgs {
  spec: string;
  sidecar: boolean;
  workspace?: string;
  name?: string;
  run?: string;
  noRun?: boolean;
  down?: string;
  health?: string;
  branch?: string;
  json: boolean;
  dryRun?: boolean;
}

export interface RepoAddResult {
  ok: boolean;
  code?: string;
  existed?: boolean;
  repo?: string;
  workspace?: string;
  mode?: "dev-managed" | "managed";
  path?: string;
  manifest?: {
    source: "repo" | "sidecar";
    file: string;
    written?: boolean;
    detected?: DetectedCommands["source"] | "--no-run";
  };
  services?: string[];
  next?: string[];
  error?: string;
  fix?: string;
  ask?: string;
  choices?: string[];
  dryRun?: boolean;
  draft?: string;
  validation?: { valid: boolean; errors: { path: string; message: string }[] };
}

const USAGE = () =>
  `${product().cli} repo add <path|git-url> [--sidecar] [-w <project>] [--name <repo>] ` +
  `[--run "<cmd>" | --no-run] [--down "<cmd>"] [--health <url>] [--branch <branch>] [--dry-run] [--json]`;

export const REPO_HELP = () =>
  [
    `\n  ${USAGE()}\n`,
    "  Add a repo to a project, with no prompts and without changing the repo.",
    "  A path is your own checkout (dev-managed); a git URL is cloned where Den",
    "  keeps its managed clones. A repo with no manifest of its own, or with",
    "  --sidecar, gets a side-car manifest in this distribution's manifests/",
    "  (never in the repo), detected from its Makefile (an `up` target), its",
    "  compose file or its package.json scripts (dev, start, test). When that",
    '  cannot decide, nothing is written and --json answers with "ask" and',
    '  "choices": re-run with --run "<cmd>", or --no-run for a repo that runs',
    "  nothing (config, docs, rulesets, shared CI): it joins the project with no",
    "  services, so nothing starts or is health-checked, and agents work in it.",
    "  A repo can be in more than one project. --health <url> adds an HTTP health",
    "  check. -w picks the project (default: the focused one, else a new",
    "  `default`). Safe to re-run: the same repo answers existed: true.",
    "  --dry-run (a local folder only): detect and validate the side-car and",
    '  print it ("draft"), writing nothing: no side-car, no project entry.\n',
    `\n  ${product().cli} repo detect <folder> [--json]\n`,
    "  Find the git repos in a folder inside your home (one or two levels deep),",
    "  say how each one runs, and suggest projects: the repos in one parent",
    "  folder go in one project named after it. Reads only: it never writes,",
    "  never runs a repo's tools and never follows a symlink.\n",
    `  ${product().cli} repo managed backfill [--json]`,
    "  Run once, after the release: opens Den's managed workflow files PR in",
    "  every project repo that needs it, one per repo with a pause between,",
    "  skipping repos with no push in 90 days. Prints repo, PR or why skipped.",
  ].join("\n");

const VALUE_FLAGS = new Set([
  "-w",
  "--workspace",
  "--name",
  "--run",
  "--down",
  "--health",
  "--branch",
]);

export function parseRepoAddArgs(argv: string[]): RepoAddArgs {
  const out: Partial<RepoAddArgs> & { sidecar: boolean; json: boolean } = {
    sidecar: false,
    json: false,
  };
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf("=");
    const flag = a.startsWith("--") && eq > 0 ? a.slice(0, eq) : a;
    if (a === "--sidecar") out.sidecar = true;
    else if (a === "--json") out.json = true;
    else if (a === "--dry-run" || a === "-n") out.dryRun = true;
    else if (a === "--no-run") out.noRun = true;
    else if (VALUE_FLAGS.has(flag)) {
      const v = flag !== a ? a.slice(eq + 1) : argv[++i];
      if (v === undefined || v === "") throw new Error(`${flag} needs a value`);
      if (flag === "-w" || flag === "--workspace") out.workspace = v;
      else if (flag === "--name") out.name = v;
      else if (flag === "--run") out.run = v;
      else if (flag === "--down") out.down = v;
      else if (flag === "--health") out.health = v;
      else out.branch = v;
    } else if (a.startsWith("-")) throw new Error(`unknown flag ${a}`);
    else positional.push(a);
  }
  if (positional.length !== 1)
    throw new Error("repo add needs one <path|git-url>");
  return { ...out, spec: positional[0] } as RepoAddArgs;
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function runnable(): string {
  const cli = product().cli;
  return fs.existsSync(path.join(getDistRoot(), "bin", cli))
    ? `./bin/${cli}`
    : cli;
}

function isUrlSpec(spec: string, cwd: string): boolean {
  if (fs.existsSync(path.resolve(cwd, spec))) return false;
  return (
    /^(https?|ssh|git|file):\/\//.test(spec) ||
    /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:/.test(spec)
  );
}

function defaultBranchOf(url: string): string {
  try {
    const out = execFileSync("git", ["ls-remote", "--symref", url, "HEAD"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 30_000,
    });
    return /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(out)?.[1] ?? "main";
  } catch {
    return "main";
  }
}

function workspaceTarget(
  named: string | undefined,
):
  | { key: string; typed: string; exists: boolean }
  | { error: string; code?: string } {
  const file = readWorkspacesFile();
  const first = Object.keys(file.workspaces).length
    ? ""
    : suggestedProjectName();
  const typed = (named ?? getFocusedWorkspaceName() ?? first).trim();
  if (!typed) return { error: "name a project", code: "project_required" };
  const key = resolveWorkspaceKey(typed, file.workspaces);
  if (key) return { key, typed, exists: true };
  const refusal = workspaceNameRefusal(typed, file.workspaces);
  if (refusal) return { error: `project "${typed}": ${refusal}` };
  const slug = workspaceSlug(typed)!;
  const reserved =
    reservedWorkspaceError(slug) ?? reservedWorkspaceError(typed);
  if (reserved) return { error: reserved };
  return { key: slug, typed, exists: false };
}

function targetWorkspace(t: { key: string; typed: string }): {
  name: string;
  created: boolean;
} {
  const file = readWorkspacesFile();
  const name = t.key;
  if (file.workspaces[name]) return { name, created: false };
  file.workspaces[name] =
    t.typed === name ? { services: {} } : { name: t.typed, services: {} };
  if (!file.active.includes(name)) file.active.push(name);
  if (!file.focus || !file.workspaces[file.focus]) file.focus = name;
  writeWorkspacesFile(file);
  return { name, created: true };
}

function sidecarFile(key: string): string {
  return path.join(heldManifestsDir(), `${key}${product().manifestYml}`);
}

export type ManifestValidator = (manifest: unknown) => {
  valid: boolean;
  errors: { path: string; message: string }[];
};

export function repoAdd(
  a: RepoAddArgs,
  validate: ManifestValidator,
  cwd: string = getInvokeCwd(),
): RepoAddResult {
  const bin = runnable();
  const url = isUrlSpec(a.spec, cwd);
  if (a.name !== undefined && !NAME_RE.test(a.name))
    return {
      ok: false,
      error: `--name "${a.name}" must use only letters, digits, ".", "_" and "-"`,
      ask: "Which name should Den use for this repo?",
    };
  if (a.health !== undefined && !/^https?:\/\/\S+$/.test(a.health))
    return {
      ok: false,
      error: `--health "${a.health}" must be an http(s) URL`,
      fix: `${bin} repo add ${a.spec} --health http://localhost:<port>/ --json`,
    };

  const noRun = a.noRun === true || isNoRunChoice(a.run);
  if (noRun && a.run !== undefined && !isNoRunChoice(a.run))
    return {
      ok: false,
      error: `--no-run and --run "${a.run}" say different things: the repo runs nothing, or it starts with that command`,
      fix: `${bin} repo add ${a.spec} --no-run --json`,
    };
  if (noRun && (a.health !== undefined || a.down !== undefined))
    return {
      ok: false,
      error: `--no-run adds a repo with nothing to start, stop or check: drop ${a.health !== undefined ? "--health" : "--down"}`,
      fix: `${bin} repo add ${a.spec} --no-run --json`,
    };

  const wsTarget = workspaceTarget(a.workspace);
  if ("error" in wsTarget)
    return {
      ok: false, ...wsTarget,
      fix: `${bin} workspace list`,
    };

  if (a.dryRun && url)
    return {
      ok: false,
      dryRun: true,
      error:
        "--dry-run takes a local folder: a git URL would have to be cloned first",
      fix: `${bin} repo add <path> --dry-run --json`,
    };

  let repoPath: string;
  let mode: "dev-managed" | "managed";
  let branch: string | undefined;
  let name: string;
  if (url) {
    if (!isSafeRemote(a.spec) || !isGitRemote(a.spec))
      return {
        ok: false,
        error: `${redactRemote(a.spec)} is not a git URL Den can clone (https://, ssh://, git://, file://, user@host:path)`,
        ask: "What is the repo's clone URL, or the path of a local checkout?",
      };
    name = a.name ?? repoNameFrom(a.spec);
    if (!NAME_RE.test(name))
      return {
        ok: false,
        error: `cannot name a repo from ${redactRemote(a.spec)}`,
        fix: `${bin} repo add ${a.spec} --name <repo> --json`,
      };
    branch = a.branch ?? defaultBranchOf(a.spec);
    mode = "managed";
    const existing = path.join(DEN_SERVICES_DIR, name, branch);
    try {
      repoPath = fs.existsSync(path.join(existing, ".git"))
        ? existing
        : ensureManagedServiceClone(name, a.spec, branch, false);
    } catch (e) {
      if (!fs.existsSync(path.join(existing, ".git")))
        return {
          ok: false,
          error: `could not clone ${redactRemote(a.spec)}@${branch}: ${(e as Error).message.split("\n")[0]}`,
          ask: "Can you clone this URL with git on this machine (is access set up)? If the default branch is not main, which branch should Den use?",
          fix: `${bin} repo add ${a.spec} --branch <branch> --json`,
        };
      repoPath = existing;
    }
  } else {
    repoPath = path.resolve(cwd, a.spec);
    if (!fs.existsSync(repoPath) || !fs.statSync(repoPath).isDirectory())
      return {
        ok: false,
        error: `no folder at ${repoPath}`,
        ask: "Which folder holds the repo? (a local path, or a git URL to clone)",
      };
    mode = "dev-managed";
    name = "";
  }

  const own = repoManifestPath(repoPath);
  if (own && a.sidecar)
    return {
      ok: false,
      error: `${repoPath} has its own manifest (${path.basename(own)}), and Den always uses a repo's own manifest over a side-car`,
      fix: `${bin} repo add ${a.spec} --json`,
      ask: `Use the repo's own ${path.basename(own)} as it is? To change what this distribution runs, Den reads manifests/<repo>.override${path.extname(product().manifestYml)} on top of it.`,
    };
  const key = url
    ? (originRepoName(repoPath) ?? name)
    : (originRepoName(repoPath) ?? path.basename(repoPath));
  let manifestInfo: RepoAddResult["manifest"];
  let drafted:
    | { manifest: Record<string, unknown>; text: string; valid: boolean }
    | undefined;
  if (own) {
    manifestInfo = { source: "repo", file: own };
  } else {
    const held = heldManifestPath(repoPath);
    if (held) {
      manifestInfo = { source: "sidecar", file: held, written: false };
    } else {
      const d = noRun
        ? null
        : detectRunCommands(repoPath, { run: a.run, down: a.down });
      if (d && !d.decided) {
        const start = d.choices.find((c) => !isNoRunChoice(c));
        return {
          ok: false,
          error: `Den could not tell how ${repoPath} starts`,
          ask: d.ask,
          choices: d.choices,
          fix: `${bin} repo add ${a.spec}${a.sidecar ? " --sidecar" : ""} ${start ? `--run "${start}"` : "--no-run"} --json`,
        };
      }
      const mName = a.name ?? (url ? name : key);
      if (!NAME_RE.test(mName))
        return {
          ok: false,
          error: `cannot name a repo from the folder "${key}"`,
          fix: `${bin} repo add ${a.spec} --name <repo> --json`,
        };
      const manifest = d
        ? sidecarManifest(
            mName,
            d.commands,
            a.health ?? draftHealthUrl(repoPath, d.commands),
          )
        : noServicesManifest(mName, detectTestCommand(repoPath));
      const v = validate(manifest);
      const dry = a.dryRun
        ? {
            dryRun: true,
            draft: formatManifestYaml(manifest),
            validation: { valid: v.valid, errors: v.errors },
          }
        : {};
      if (!v.valid)
        return {
          ok: false,
          error: `the detected manifest is not valid: ${v.errors.map((e) => `${e.path} ${e.message}`).join("; ")}`,
          fix: `${bin} repo add ${a.spec} --run "<command>" --json`,
          ...dry,
        };
      const file = sidecarFile(key);
      if (a.dryRun) {
        drafted = { manifest, text: dry.draft as string, valid: v.valid };
      } else {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, formatManifestYaml(manifest), {
          encoding: "utf-8",
          flag: "wx",
        });
      }
      manifestInfo = {
        source: "sidecar",
        file,
        written: !a.dryRun,
        detected: d ? d.commands.source : "--no-run",
      };
    }
  }

  const manifest = drafted
    ? (drafted.manifest as unknown as ReturnType<typeof readManifest>)
    : readManifest(repoPath);
  if (!manifest)
    return {
      ok: false,
      error: `Den cannot read the manifest at ${manifestInfo.file}`,
      fix: `${bin} validate ${repoPath}`,
    };
  const runs = Object.keys(manifest.services ?? {});
  if (noRun && runs.length > 0)
    return {
      ok: false,
      error: `${manifestInfo.file} already runs ${runs.join(", ")}, and --no-run never changes a manifest`,
      ask: "Should this repo run nothing? Then its manifest's services should be empty.",
      fix: `edit ${manifestInfo.file}: set "services: {}", then ${bin} repo add ${a.spec} --json`,
    };
  if (!url)
    name =
      a.name ??
      (typeof manifest.name === "string" && manifest.name
        ? manifest.name
        : path.basename(repoPath));
  if (!NAME_RE.test(name))
    return {
      ok: false,
      error: `cannot use "${name}" as a repo name`,
      fix: `${bin} repo add ${a.spec} --name <repo> --json`,
    };

  if (a.dryRun) {
    const flags = [
      a.name !== undefined ? ` --name ${a.name}` : "",
      noRun ? " --no-run" : a.run !== undefined ? ` --run "${a.run}"` : "",
      a.down !== undefined ? ` --down "${a.down}"` : "",
      a.health !== undefined ? ` --health ${a.health}` : "",
      a.workspace !== undefined ? ` -w ${JSON.stringify(a.workspace)}` : "",
    ].join("");
    return {
      ok: true,
      dryRun: true,
      repo: name,
      workspace: wsTarget.key,
      mode,
      path: repoPath,
      manifest: manifestInfo,
      services: runs,
      ...(drafted
        ? {
            draft: drafted.text,
            validation: { valid: drafted.valid, errors: [] },
          }
        : {}),
      next: [`${bin} repo add ${a.spec}${flags} --json`],
    };
  }

  const ws = targetWorkspace(wsTarget);
  const file = readWorkspacesFile();
  const entries = file.workspaces[ws.name].services;
  const mine = Object.keys(entries).filter(
    (k) => k === name || k.startsWith(`${name}/`),
  );
  const same = (k: string) =>
    entries[k].mode === mode &&
    (mode === "dev-managed"
      ? path.resolve(entries[k].path ?? "") === repoPath
      : (entries[k].branch ?? "main") === branch);
  const services = runs;
  const next = [
    ...(services.length > 0 ? [`${bin} up ${name} --json`] : []),
    `${bin} web up --no-open --json`,
    `${bin} doctor --json`,
  ];
  const base = {
    repo: name,
    workspace: ws.name,
    mode,
    path: repoPath,
    manifest: manifestInfo,
    services,
    next,
  };
  if (mine.length > 0 && mine.every(same))
    return { ok: true, existed: true, ...base };
  if (mine.length > 0)
    return {
      ok: false,
      error: `project "${ws.name}" already has a different "${name}" (${mine.map((k) => entries[k].path ?? `managed ${entries[k].branch ?? "main"}`).join(", ")})`,
      ask: `Replace the "${name}" in project "${ws.name}" with ${repoPath}, or add this one under another name?`,
      fix: `${bin} relocate ${name} ${repoPath} -w ${ws.name}`,
      choices: [
        `${bin} relocate ${name} ${repoPath} -w ${ws.name}`,
        `${bin} repo add ${a.spec} --name <other-name> --json`,
      ],
    };
  entries[name] =
    mode === "managed"
      ? { mode, branch: branch ?? "main" }
      : { mode, path: repoPath };
  writeWorkspacesFile(file);
  if (mode === "managed") {
    upsertCatalogEntry(name, {
      gh: ghName(parseGitHubOwnerRepo(a.spec)),
      remote: a.spec,
    });
  } else if (!readCatalog()[name]) {
    upsertCatalogEntry(name, { gh: ghName(getGitHubCoords(repoPath)) });
  }
  return { ok: true, existed: false, ...base };
}

function ghName(c: { owner: string; repo: string } | null): string {
  return c ? `${c.owner}/${c.repo}` : "";
}

function printHuman(r: RepoAddResult): void {
  if (r.dryRun && r.ok) {
    console.log(
      `✓ Dry run: ${r.repo} would be added to project ${r.workspace} (${r.mode}, ${r.path}); nothing was written`,
    );
    if (r.manifest)
      console.log(
        `  manifest: ${r.manifest.source} ${r.manifest.file}${r.draft ? ` (would be written, from ${r.manifest.detected})` : ""}`,
      );
    if (r.draft) console.log(`\n${r.draft.replace(/^/gm, "    ")}`);
    console.log(`  To add it: ${r.next?.[0] ?? ""}`);
    return;
  }
  if (!r.ok) {
    console.error(`✗ repo add: ${r.error}`);
    if (r.ask) console.error(`  ${r.ask}`);
    for (const c of r.choices ?? []) console.error(`    - ${c}`);
    if (r.fix) console.error(`  Run: ${r.fix}`);
    return;
  }
  console.log(
    r.existed
      ? `✓ ${r.repo} is already in project ${r.workspace} (${r.mode}, ${r.path})`
      : `✓ Added ${r.repo} to project ${r.workspace} (${r.mode}, ${r.path})`,
  );
  if (r.manifest)
    console.log(
      `  manifest: ${r.manifest.source} ${r.manifest.file}${r.manifest.written ? ` (written, from ${r.manifest.detected})` : ""}`,
    );
  if (r.services?.length === 0)
    console.log(
      "  services: none (it runs nothing: nothing to start or check; agents work in it)",
    );
  console.log(`  Next: ${r.next?.[0] ?? ""}`);
}

async function cmdRepoDetect(argv: string[]): Promise<number> {
  const { processPathRules, reposDetect } = await import("./onboard-reads.js");
  const { registeredRepos } = await import("./onboard-command.js");
  const { getStateDir } = await import("../shared/paths.js");
  const json = argv.includes("--json");
  const positional = argv.filter((a) => a !== "--json");
  const bad = positional.find((a) => a.startsWith("-"));
  if (bad || positional.length !== 1) {
    const r = {
      ok: false,
      error: bad ? `unknown flag ${bad}` : "repo detect needs one <folder>",
      fix: `${runnable()} repo detect <folder> --json`,
    };
    if (json) printJson(r);
    else console.error(`✗ repo detect: ${r.error}`);
    return 2;
  }
  const given = positional[0];
  const folder =
    given.startsWith("~") || path.isAbsolute(given)
      ? given
      : path.resolve(getInvokeCwd(), given);
  const r = reposDetect(folder, processPathRules(getStateDir()), {
    registered: registeredRepos,
    bin: runnable(),
  });
  if (json) printJson(r);
  else if (!r.ok) console.error(`✗ repo detect: ${r.error}`);
  else {
    console.log(
      `✓ ${r.repos.length} repo${r.repos.length === 1 ? "" : "s"} in ${r.path}${r.truncated ? " (stopped early: more are there)" : ""}`,
    );
    for (const x of r.repos) {
      const how = x.runs
        ? x.runs.up
        : x.manifest !== "none"
          ? `its ${x.manifest === "repo" ? "own" : "side-car"} manifest`
          : (x.ask ?? "");
      const inWs = x.registered?.length
        ? ` (in ${x.registered.map((g) => g.workspace).join(", ")})`
        : "";
      console.log(`  ${x.name.padEnd(20)} ${how}${inWs}`);
    }
    if (r.workspaces.length) {
      console.log("\n  Suggested projects:");
      for (const w of r.workspaces)
        console.log(`  ${w.name.padEnd(20)} ${w.repos.join(", ")}`);
    }
    if (r.next[0]) console.log(`\n  Next: ${r.next[0]}`);
  }
  return r.ok ? 0 : 1;
}

export async function cmdRepo(
  argv: string[],
  validate: ManifestValidator,
): Promise<number> {
  const [sub, ...rest] = argv;
  if (!sub || sub === "-h" || sub === "--help" || rest.includes("--help")) {
    console.log(REPO_HELP());
    return sub ? 0 : 1;
  }
  const json = rest.includes("--json");
  if (sub === "detect") return cmdRepoDetect(rest);
  if (sub === "managed")
    return (await import("./managed-files/managed-command.js")).cmdRepoManaged(
      rest,
    );
  if (sub !== "add") {
    const r = {
      ok: false,
      error: `unknown repo subcommand "${sub}"`,
      fix: `${runnable()} repo add <path|git-url> --json`,
    };
    if (json) printJson(r);
    else console.error(`✗ ${r.error}\n${REPO_HELP()}`);
    return 2;
  }
  let args: RepoAddArgs;
  try {
    args = parseRepoAddArgs(rest);
  } catch (e) {
    const r = {
      ok: false,
      error: (e as Error).message,
      fix: `${runnable()} repo add <path|git-url> --json`,
    };
    if (json) printJson(r);
    else console.error(`✗ repo add: ${r.error}\n  usage: ${USAGE()}`);
    return 2;
  }
  let r: RepoAddResult;
  try {
    r = args.json
      ? await quietStdout(async () => repoAdd(args, validate))
      : repoAdd(args, validate);
  } catch (e) {
    r = { ok: false, error: (e as Error).message };
  }
  if (args.json) printJson(r);
  else printHuman(r);
  return r.ok ? 0 : 1;
}
