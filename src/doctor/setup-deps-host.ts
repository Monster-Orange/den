import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import {
  readSecretsConfig,
  resolveProvider,
  strategyFor,
} from "../secrets/stores/index.js";
import { getDistRoot } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { needsDocker } from "../projects/repo-detect.js";
import {
  heldManifestsDir,
  parseManifestText,
  readManifest,
} from "../projects/manifest/read-manifest.js";
import { onPath, registeredRepoDirs } from "./doctor-onboard.js";
import { runSetupDeps, type SetupDepsIo } from "./setup-deps.js";
import { setupTools } from "./setup-tools.js";

interface RepoNeeds {
  needsDocker: boolean;
  declared: unknown[];
}

function heldManifests(): unknown[] {
  const dir = heldManifestsDir();
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((n) => /\.(ya?ml|json)$/.test(n))
    .flatMap((n) => {
      try {
        const file = path.join(dir, n);
        return [parseManifestText(file, fs.readFileSync(file, "utf-8"))];
      } catch {
        return [];
      }
    });
}

export function repoNeeds(): RepoNeeds {
  const out: RepoNeeds = { needsDocker: false, declared: [] };
  const take = (manifest: unknown, dir?: string) => {
    if (needsDocker(manifest, dir)) out.needsDocker = true;
    const tools = (manifest as { tools?: unknown } | null)?.tools;
    if (Array.isArray(tools)) out.declared.push(...tools);
  };
  take(readManifest(getDistRoot()));
  for (const m of heldManifests()) take(m);
  for (const { dir } of registeredRepoDirs())
    take(readManifest(dir), fs.existsSync(dir) ? dir : undefined);
  return out;
}

function ask(question: string): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.on("close", () => resolve(false));
    rl.question(question, (a) => {
      resolve(/^(y(es)?)?$/i.test(a.trim()));
      rl.close();
    });
  });
}

function hostIo(engineRoot: string, also: readonly string[]): SetupDepsIo {
  const provider = resolveProvider(readSecretsConfig());
  const script = path.join(engineRoot, "scripts", "setup-secrets.ts");
  const secrets = (args: string[], stdio: "inherit" | "ignore") =>
    spawnSync(process.execPath, [...process.execArgv, script, ...args], {
      stdio,
    }).status ?? 1;
  return {
    sources: {
      platform: process.platform,
      secretsCli: provider.implicit
        ? undefined
        : strategyFor(provider.name).capabilities.cli,
      also,
      ...repoNeeds(),
    },
    has: (id) =>
      onPath(id) ||
      (id === "docker" &&
        ["OrbStack", "Docker"].some((app) =>
          fs.existsSync(`/Applications/${app}.app`),
        )),
    interactive: Boolean(process.stdin.isTTY),
    ask,
    run: (cmd, args) => spawnSync(cmd, args, { stdio: "inherit" }).status ?? 1,
    ghSignedIn: () =>
      spawnSync("gh", ["auth", "status"], { stdio: "ignore", timeout: 30_000 })
        .status === 0,
    secretsReady: () => secrets(["--check"], "ignore") === 0,
    setupSecrets: () => secrets([], "inherit"),
    log: (line) => console.log(line),
  };
}

export async function setupDependencies(
  engineRoot: string,
  also: readonly string[] = [],
): Promise<void> {
  console.log(`\n${product().title}: checking the tools your repos need`);
  const r = await runSetupDeps(hostIo(engineRoot, also));
  if (!r.missing.length && !r.notReady.length)
    console.log("  ✓ every tool is installed and signed in");
}

export function coveredTools(engineRoot: string): string[] {
  return setupTools(hostIo(engineRoot, []).sources).map((t) => t.id);
}

export async function setupClonedDependencies(
  engineRoot: string,
  covered: readonly string[],
): Promise<void> {
  await runSetupDeps(hostIo(engineRoot, []), covered);
}
