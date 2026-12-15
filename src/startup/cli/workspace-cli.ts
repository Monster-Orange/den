import {
  UnpushedWorkError,
  describeWork,
  type RepoWork,
} from "../../projects/unpushed-work.js";
import {
  type DeleteChoice,
  type WorkspaceVerb,
  workspaceViaServer,
  workspacePersonRefusal,
  seedResetRefusal,
  seedResetViaServer,
} from "../../projects/workspace-person.js";
import { requireProject } from "../../projects/environment-manager/require-project.js";
import { personServerFor } from "../../sign-in/person-server-cli.js";
import chalk from "chalk";
import { DenCliChecks } from "./checks-cli.js";
import {
  getActiveWorkspace,
  parseAddress,
  DEN_SERVICES_DIR,
  readWorkspacesFile,
  writeWorkspacesFile,
  activateWorkspace,
  deactivateWorkspace,
  setActiveWorkspace,
  createWorkspace,
  getActiveWorkspaces,
  setFocusedWorkspace,
  resolveWorkspaceInput,
  deleteWorkspaceConfig,
  generateVSCodeWorkspace,
  syncJetBrainsWorkspaceSymlinks,
  DEN_WORKSPACES_DIR,
} from "../../projects/environment-manager/workspaces.js";
import {
  readCatalog,
  resolveRepoCloneSource,
  needsGhRepair,
  upsertCatalogEntry,
} from "../../projects/environment-manager/catalog.js";
import { githubOrgFor } from "../../projects/environment-manager/workspace-org.js";
import {
  ensureManagedServiceClone,
  fetchAndFastForward,
  hasSetupSucceeded,
  hasSetupCommand,
  runSetupHidden,
  markSetupSucceeded,
  runSetupInteractive,
  deleteWorkspaceDirectory,
  checkBehindCount,
  pullRepo,
} from "../../projects/environment-manager/workspace-manager.js";
import * as nodePath from "path";
import * as fs from "fs";
import { spinner as ora } from "../../shared/cli/spinner.js";
import { product } from "../../shared/product.js";
import { seedSecretsFromSibling } from "../../projects/environment-manager/secrets-check.js";
import {
  recoverStalledSetup,
  confirmWithTimeout,
  STALLED_SETUP_CONFIRM_TIMEOUT_MS,
} from "../../projects/stalled-setup-recovery.js";
import {
  blueprintWorkspaces,
  isMultiBlueprint,
  blueprintAlreadySeeded,
  defaultWorkspaceHasServices,
  markDefaultWorkspaceDeclined,
  seedBlueprintWorkspaces,
  seedDefaultWorkspace,
  defaultWorkspaceNeedsSeeding,
  topUpDefaultWorkspace,
} from "../../projects/environment-manager/default-workspace.js";
import { plural, noun } from "../../shared/plural.js";
import { cliPrompts } from "../../shared/cli/prompts.js";
import { takeAppFlag } from "../../apps/applications-command.js";
import { resolveTargetWorkspace } from "../../projects/target-workspace.js";
import {
  orgFlag,
  registerOrg,
  orgListRows,
  sameOrg,
  printOrgWarnings,
} from "../../projects/org-command.js";
import { readManifest } from "../../projects/manifest/read-manifest.js";
import { getGitHubCoords } from "../../gate/smoke/git-remote.js";
import { getReposRoot, readUserConfig } from "../../shared/den-config.js";
import { execSync } from "child_process";
import { loadAliasResolver } from "../../projects/environment-manager/derivation/load-alias.js";
import { resolveCwdRepo } from "../../projects/invocation-target.js";
import { stackNamespaceRows } from "../../projects/stacks/namespace.js";
import { newTable } from "../../shared/cli/table.js";
import {
  releaseWorkspaceDaemons,
  getWorkspaceServices,
} from "../../projects/environment-manager/service-runner.js";
import {
  runningComposeProjects,
  runningWorkspaceStacks,
} from "../../projects/stacks/status.js";
import { composeStacksNotice } from "../../projects/workspace-notes.js";
import { workspaceNameRefusal } from "../../projects/workspace-name.js";
import { getDistRoot, getStateDir } from "../../shared/paths.js";
import { WORKSPACE_SUBCOMMANDS } from "./help-cli.js";
import { listRecords } from "../../shared/agents/records.js";

function printUnpushed(unpushed: Record<string, unknown[]> | undefined): void {
  const rows = Object.values(unpushed ?? {}).flat() as RepoWork[];
  if (!rows.length) return;
  console.log(chalk.red("  Work that exists only on this computer:"));
  for (const w of rows)
    console.log(chalk.red(`    ${w.repo}: ${describeWork(w)}`));
  console.log(
    chalk.gray(
      `  Add --delete-unpushed to delete this work too, or leave out --delete-files to keep the files.\n`,
    ),
  );
}

async function workspaceThroughServer(
  verb: WorkspaceVerb,
  name: string,
  done: string,
  choice: DeleteChoice = {},
): Promise<boolean> {
  const a = await workspaceViaServer(verb, name, personServerFor(), choice);
  if (a.kind === "unanswered") return false;
  if (a.kind === "refused") {
    console.log(chalk.red(`\n  ${a.error}; nothing was changed.`));
    if (a.code === "unpushed_work") printUnpushed(a.unpushed);
    else console.log("");
    process.exitCode = 1;
  } else console.log(chalk.green(`\n  ✓ ${done}\n`));
  return true;
}

function refuseAgentWorkspace(verb: WorkspaceVerb): boolean {
  const why = workspacePersonRefusal(verb);
  if (!why) return false;
  console.log(chalk.red(`\n  ${why}\n`));
  process.exitCode = 1;
  return true;
}

export class DenCliWorkspace extends DenCliChecks {
  protected cloneMissingManagedRepos(): void {
    const ws = getActiveWorkspace();
    if (!ws) return;
    const catalog = readCatalog();

    for (const [address, wsEntry] of Object.entries(ws.config.services)) {
      if (wsEntry.mode !== "managed") continue;
      const { repoName } = parseAddress(address);
      const catalogEntry = catalog[repoName];
      if (!catalogEntry) continue;
      const branch = wsEntry.branch ?? "main";
      try {
        const ghSlug = resolveRepoCloneSource(repoName, catalog, () =>
          githubOrgFor(ws.name),
        );
        if (needsGhRepair(catalogEntry, ghSlug))
          upsertCatalogEntry(repoName, { ...catalogEntry, gh: ghSlug });
        ensureManagedServiceClone(repoName, ghSlug, branch);
      } catch (err) {
        console.log(
          chalk.red(
            `  ✗ Failed to clone ${repoName}: ${(err as Error).message}`,
          ),
        );
      }
    }
  }

  protected pullManagedClonesFor(repoNames: string[]): void {
    const ws = getActiveWorkspace();
    if (!ws) return;
    const want = new Set(repoNames);
    const seen = new Set<string>();
    let any = false;
    for (const [address, wsEntry] of Object.entries(ws.config.services)) {
      if (wsEntry.mode !== "managed") continue;
      const { repoName } = parseAddress(address);
      if (!want.has(repoName) || seen.has(repoName)) continue;
      seen.add(repoName);
      const branch = wsEntry.branch ?? "main";
      const cloneDir = nodePath.join(DEN_SERVICES_DIR, repoName, branch);
      if (!fs.existsSync(cloneDir)) continue;
      any = true;
      const spinner = ora(`pull ${chalk.bold(repoName)}...`).start();
      const r = fetchAndFastForward(cloneDir);
      if (r.pulled) {
        spinner.succeed(
          `pulled ${chalk.bold(repoName)} (+${r.behind} commit${r.behind === 1 ? "" : "s"})`,
        );
      } else if (r.behind === 0) {
        spinner.succeed(`${chalk.bold(repoName)} up to date`);
      } else if (r.behind === -1) {
        spinner.warn(
          `${chalk.bold(repoName)} — no upstream / unreachable, skipped`,
        );
      } else {
        spinner.fail(
          `pull ${chalk.bold(repoName)} — ${r.behind} behind but fast-forward failed`,
        );
        console.log(
          chalk.yellow(
            `    Diverged or local changes in ${cloneDir}. Resolve manually ` +
              `(or \`${product().cli} sync\`); starting on the current commit.`,
          ),
        );
      }
    }
    if (any) console.log();
  }

  protected async ensureManagedClonesFor(
    repoNames: string[],
  ): Promise<string[]> {
    const ws = getActiveWorkspace();
    if (!ws) return [];
    const catalog = readCatalog();
    const want = new Set(repoNames);
    const handled = new Set<string>();
    const failed: string[] = [];
    const needsSetup: { repoName: string; repoPath: string }[] = [];

    for (const [address, wsEntry] of Object.entries(ws.config.services)) {
      if (wsEntry.mode !== "managed") continue;
      const { repoName } = parseAddress(address);
      if (!want.has(repoName) || handled.has(repoName)) continue;
      const branch = wsEntry.branch ?? "main";
      const cloneDir = nodePath.join(DEN_SERVICES_DIR, repoName, branch);
      handled.add(repoName);

      if (fs.existsSync(cloneDir)) {
        if (!hasSetupSucceeded(cloneDir) && hasSetupCommand(cloneDir)) {
          needsSetup.push({ repoName, repoPath: cloneDir });
        }
        continue;
      }

      const ghSlug = resolveRepoCloneSource(repoName, catalog, () =>
        githubOrgFor(ws.name),
      );
      if (needsGhRepair(catalog[repoName], ghSlug))
        upsertCatalogEntry(repoName, { ...catalog[repoName], gh: ghSlug });
      try {
        ensureManagedServiceClone(repoName, ghSlug, branch, false);
        const seeded = seedSecretsFromSibling(repoName, cloneDir);
        if (seeded) {
          console.log(
            chalk.gray(
              `  ↳ filled ${seeded.filled.length} local secret(s) from ${seeded.donorPath}: ${seeded.filled.join(", ")}`,
            ),
          );
        }
        needsSetup.push({ repoName, repoPath: cloneDir });
      } catch (err) {
        console.log(
          chalk.red(
            `  ✗ Failed to clone ${repoName}: ${(err as Error).message}`,
          ),
        );
        failed.push(repoName);
      }
    }

    for (const { repoName, repoPath } of needsSetup) {
      const spinner = ora(`setup ${chalk.bold(repoName)}...`).start();
      const tail: string[] = [];
      const { code, stalledPrompt } = await runSetupHidden(repoPath, (line) => {
        tail.push(line);
        if (tail.length > 25) tail.shift();
        spinner.text = `setup ${chalk.bold(repoName)}: ${chalk.gray(line.slice(0, 80))}`;
      });
      if (code === 0) {
        markSetupSucceeded(repoPath);
        spinner.succeed(`setup ${chalk.bold(repoName)}`);
      } else if (stalledPrompt) {
        spinner.fail(
          `setup ${chalk.bold(repoName)} needs an interactive terminal`,
        );
        const recovered = await recoverStalledSetup(
          repoName,
          repoPath,
          stalledPrompt,
          {
            isInteractive: () =>
              !!(process.stdin.isTTY && process.stdout.isTTY),
            confirm: (message) =>
              confirmWithTimeout(message, STALLED_SETUP_CONFIRM_TIMEOUT_MS),
            runSetupInteractive,
            markSetupSucceeded,
            log: (line) => console.log(line),
          },
        );
        if (!recovered) failed.push(repoName);
      } else {
        spinner.fail(`setup ${chalk.bold(repoName)} failed (exit ${code})`);
        console.log(
          chalk.red(`\n  ── setup output for ${repoName} (last lines) ──`),
        );
        for (const l of tail) console.log(chalk.gray(`  │ ${l}`));
        console.log(
          chalk.red(`  ───────────────────────────────────────────────`),
        );
        console.log(
          chalk.yellow(
            `  Fix setup in ${repoPath}, then re-run \`${product().cli} up\` ` +
              `(or \`${product().cli} setup ${repoName}\`).\n`,
          ),
        );
        failed.push(repoName);
      }
    }

    return failed;
  }

  protected focusedWs(): string {
    return requireProject(process.env.DEN_WORKSPACE_OVERRIDE);
  }

  protected async seedDefaultWorkspaceFlow(
    reason: "auto" | "init",
    reset = false,
    via: "init" | "workspace seed" = "workspace seed",
  ): Promise<boolean> {
    const early = seedResetRefusal({ reset, willReset: false, via });
    if (early) {
      console.error(chalk.red(`\n  ❌ ${early}.\n`));
      process.exitCode = 1;
      return false;
    }
    const bps = blueprintWorkspaces();
    if (bps.length === 0) {
      if (reason === "init") {
        console.log(
          chalk.yellow(
            `\n  No defaults.workspace.repos or defaults.workspaces in ${product().configFile} — nothing to seed.\n`,
          ),
        );
      }
      return false;
    }
    const multi = isMultiBlueprint();
    if (blueprintAlreadySeeded()) {
      console.log(
        chalk.green(
          multi
            ? `\n  ✓ ${plural(bps.length, "project")} already seeded (${bps.map((b) => b.name).join(", ")}): nothing changed.\n`
            : `\n  ✓ Default project already seeded — ${plural(bps[0].repos.length, "repo")} (managed): nothing changed.\n`,
        ),
      );
      return false;
    }
    const willReset = defaultWorkspaceHasServices();
    const byPrompt = seedResetRefusal({ reset, willReset, via });
    if (byPrompt) {
      console.error(chalk.red(`\n  ❌ ${byPrompt}.\n`));
      process.exitCode = 1;
      return false;
    }
    const interactive = !!(process.stdin.isTTY && process.stdout.isTTY);
    if (willReset && !interactive && !reset) {
      const what = multi ? "the blueprint's projects" : "the default project";
      console.error(
        chalk.red(
          `\n  ❌ Not resetting ${what}: it has entries, and a reset replaces them all\n` +
            `     (your own dev-managed checkouts included) with managed clones.\n` +
            `     Nothing changed. To reset anyway: ${product().cli} ${via} --reset\n`,
        ),
      );
      process.exitCode = 1;
      return false;
    }

    for (const bp of bps) {
      const label = multi ? `Project ${bp.name}` : "Default project";
      console.log(
        chalk.cyan(
          `\n  ${label} — ${plural(bp.repos.length, "repo")}, all managed:`,
        ),
      );
      console.log(chalk.gray(`    ${bp.repos.join(", ")}`));
    }
    console.log(
      chalk.gray(
        `  ${product().title} clones + tracks them on their branch under ${product().servicesDir}/. Switch any`,
      ),
    );
    console.log(
      chalk.gray(
        `  to your own checkout anytime: \`${product().cli} use-local <repo>\` (revert: use-managed).\n`,
      ),
    );

    if (interactive) {
      const what = multi ? "these projects" : "the default project";
      const question = willReset
        ? `  Reset ${what} to this shipped set?`
        : `  Seed ${what} now?`;
      const ok = await cliPrompts.confirm(question, !willReset);
      if (!ok) {
        if (reason === "auto") {
          markDefaultWorkspaceDeclined();
          console.log(
            chalk.gray(
              `  Skipped — run \`${product().cli} workspace seed\` to set it up later.\n`,
            ),
          );
        } else {
          console.log(chalk.gray("  Aborted.\n"));
        }
        return false;
      }
    }

    if (willReset) {
      const via = await seedResetViaServer(personServerFor());
      if (via.kind === "refused") {
        console.error(chalk.red(`\n  ❌ ${via.error}; nothing was changed.\n`));
        process.exitCode = 1;
        return false;
      }
      if (via.kind === "done") {
        console.log(
          chalk.green(
            `  ✓ ${plural(via.seeded.length, "project")} reset to the blueprint (${via.seeded.map((w) => w.name).join(", ")}). ` +
              `Run \`${product().cli} up <repo>\` to bring up its closure.\n`,
          ),
        );
        return true;
      }
    }
    if (multi) {
      const seeded = seedBlueprintWorkspaces();
      const focus = readWorkspacesFile().focus;
      console.log(
        chalk.green(
          `  ✓ ${plural(seeded.length, "project")} ${willReset ? "reset to the blueprint" : "ready"} (${seeded.map((w) => w.name).join(", ")}), all active; focus: ${focus}. ` +
            `Run \`${product().cli} up <repo>\` to bring up its closure.\n`,
        ),
      );
      return true;
    }
    const seeded = seedDefaultWorkspace();
    console.log(
      chalk.green(
        `  ✓ Default project ${willReset ? "reset to the blueprint" : "ready"} — ${plural(seeded.length, "repo")} (managed). ` +
          `Run \`${product().cli} up <repo>\` to bring up its closure.\n`,
      ),
    );
    return true;
  }

  protected async ensureWorkspaceSeeded(): Promise<void> {
    if (defaultWorkspaceNeedsSeeding()) {
      if (process.stdin.isTTY && process.stdout.isTTY) {
        await this.seedDefaultWorkspaceFlow("auto");
      } else {
        const hint = isMultiBlueprint()
          ? "no projects yet: run `{cli} workspace seed` to create them from the blueprint"
          : "default project is empty: run `{cli} workspace seed` to fill it from the blueprint";
        console.error(chalk.gray(`  ${hint.replace("{cli}", product().cli)}`));
      }
      return;
    }
    const added = topUpDefaultWorkspace();
    if (added.length > 0) {
      console.log(
        chalk.gray(
          `  default project: added standard ${noun(added.length, "repo")} ${added.join(", ")} (managed)`,
        ),
      );
    }
  }

  protected pickTargetWorkspace(command: string, args: string[]): boolean {
    if (process.env.DEN_WORKSPACE_OVERRIDE) return true;
    const terminator = args.indexOf("--");
    const own = terminator === -1 ? args : args.slice(0, terminator);
    let rest: string[];
    try {
      const taken = takeAppFlag(own);
      if (taken.app) return true;
      rest = taken.rest;
    } catch {
      return true;
    }
    const names = rest.filter((a) => !a.startsWith("-"));
    const r = resolveTargetWorkspace(names, product().cli, command);
    if (!r.ok) {
      console.error(chalk.red(`\n  ✗ ${r.error}\n`));
      process.exitCode = 1;
      return false;
    }
    if (r.workspace) {
      process.env.DEN_WORKSPACE_OVERRIDE = r.workspace;
      console.log(
        chalk.gray(
          `\n  ${names.join(", ")}: in project ${r.workspace} (not the focus)`,
        ),
      );
    }
    return true;
  }

  protected async cmdRegister(args: string[]): Promise<void> {
    if (args.includes("-h") || args.includes("--help")) {
      console.log(
        `\n  ${product().cli} register [path] [--name <repo>] [--gh <owner/repo>] [-w <project>] [--org <id>]\n\n` +
          "  With a path: add that checkout to the catalog and the focused\n" +
          "  project as your own (dev-managed) copy, without prompts. The name\n" +
          "  defaults to the manifest's name, then the folder name; the GitHub\n" +
          "  slug to the git remote. -w writes that project (active or not)\n" +
          "  and leaves focus alone.\n" +
          "  Without a path: choose a local checkout or a managed clone interactively;\n" +
          "  a managed clone comes from the project's org, or --org <id>.\n",
      );
      return;
    }
    const repoPathArg = args.find(
      (a, i) =>
        !a.startsWith("-") && !/^--(name|gh|org)$/.test(args[i - 1] ?? ""),
    );
    if (!repoPathArg && !process.stdin.isTTY) {
      process.stderr.write(
        `register needs a terminal (stdin is not a TTY); without one: ` +
          `${product().cli} register <path> [--name <repo>] [--gh <owner/repo>] [-w <project>]\n`,
      );
      process.exitCode = 2;
      return;
    }
    const ws = getActiveWorkspace();
    if (!ws) {
      console.log(
        chalk.red(
          `\n  No active project. Create one first: ${product().cli} workspace create\n`,
        ),
      );
      return;
    }

    if (repoPathArg) {
      const flag = (n: string) => {
        const i = args.indexOf(n);
        return i >= 0 ? args[i + 1] : undefined;
      };
      await this.registerPath(ws, repoPathArg, flag("--name"), flag("--gh"));
      return;
    }

    const source = await cliPrompts.promptForRegistrationSource();

    if (source === "local") {
      await this.registerLinked(ws);
    } else {
      await this.registerManaged(ws, orgFlag(args));
    }
  }

  private async registerPath(
    ws: {
      name: string;
      config: import("../../shared/types/index.js").WorkspaceConfig;
    },
    rawPath: string,
    nameArg: string | undefined,
    ghArg: string | undefined,
  ): Promise<void> {
    const { existsSync } = await import("fs");
    const repoPath = nodePath.resolve(rawPath);
    if (!existsSync(repoPath)) {
      console.log(chalk.red(`\n  ❌ Path does not exist: ${repoPath}\n`));
      process.exitCode = 1;
      return;
    }
    const manifest = readManifest(repoPath);
    const repoName = nameArg ?? manifest?.name ?? nodePath.basename(repoPath);
    const coords = getGitHubCoords(repoPath);
    const gh = ghArg ?? (coords ? `${coords.owner}/${coords.repo}` : undefined);
    upsertCatalogEntry(repoName, { gh: gh ?? "" });
    await this.writeWorkspaceEntries(
      ws,
      repoName,
      manifest,
      "dev-managed",
      repoPath,
      undefined,
      true,
    );
  }

  private async registerLinked(ws: {
    name: string;
    config: import("../../shared/types/index.js").WorkspaceConfig;
  }): Promise<void> {
    const catalog = readCatalog();
    const repoPath = await cliPrompts.promptForRepoPath(Object.keys(catalog));

    const { existsSync } = await import("fs");
    if (!existsSync(repoPath)) {
      console.log(chalk.red(`\n  ❌ Path does not exist: ${repoPath}\n`));
      return;
    }

    const manifest = readManifest(repoPath);
    const repoName = nodePath.relative(getReposRoot(), repoPath);

    let ghSlug: string;
    const coords = getGitHubCoords(repoPath);
    if (coords) {
      ghSlug = `${coords.owner}/${coords.repo}`;
    } else {
      ghSlug = await cliPrompts.promptForGhSlug();
    }

    upsertCatalogEntry(repoName, { gh: ghSlug });

    const linkedPath = await cliPrompts.promptForLinkedPath(repoPath);

    await this.writeWorkspaceEntries(
      ws,
      repoName,
      manifest,
      "dev-managed",
      linkedPath,
      undefined,
    );
  }

  private async registerManaged(
    ws: {
      name: string;
      config: import("../../shared/types/index.js").WorkspaceConfig;
    },
    orgArg?: string,
  ): Promise<void> {
    const org = registerOrg(ws.name, orgArg);
    if (!org) {
      console.log(
        chalk.red(
          `\n  ❌ No GitHub org to list: set github_org in ${product().configFile}, ` +
            `org: on project ${ws.name}, or pass --org <id> ` +
            `(an org with no GitHub source in orgs.<id>.sources has none)\n`,
        ),
      );
      return;
    }

    console.log(chalk.gray(`\n  Fetching repos from ${org}…`));
    let repos: { name: string; nameWithOwner: string; defaultBranch: string }[];
    try {
      const raw = execSync(
        `gh repo list ${org} --json name,nameWithOwner,defaultBranchRef --limit 100`,
        { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] },
      );
      const parsed = JSON.parse(raw) as {
        name: string;
        nameWithOwner: string;
        defaultBranchRef: { name: string };
      }[];
      repos = parsed.map((r) => ({
        name: r.name,
        nameWithOwner: r.nameWithOwner,
        defaultBranch: r.defaultBranchRef?.name ?? "main",
      }));
    } catch (err) {
      console.log(
        chalk.red(
          `\n  ❌ Could not list repos via gh CLI: ${(err as Error).message}\n`,
        ),
      );
      console.log(
        chalk.gray(
          "  Make sure `gh` is installed and authenticated (`gh auth status`).\n",
        ),
      );
      return;
    }

    if (repos.length === 0) {
      console.log(chalk.yellow(`\n  No repos found under ${org}.\n`));
      return;
    }

    const selected = await cliPrompts.promptForGhOrgRepo(repos);
    const branch = await cliPrompts.promptForBranch(selected.defaultBranch);

    const repoName = selected.name;
    upsertCatalogEntry(repoName, { gh: selected.nameWithOwner });
    console.log(
      chalk.gray(
        `\n  ✓ Added ${repoName} to catalog (gh: ${selected.nameWithOwner})`,
      ),
    );

    await this.writeWorkspaceEntries(
      ws,
      repoName,
      null,
      "managed",
      undefined,
      branch,
    );
  }

  private async writeWorkspaceEntries(
    ws: {
      name: string;
      config: import("../../shared/types/index.js").WorkspaceConfig;
    },
    repoName: string,
    manifest: ReturnType<typeof readManifest>,
    mode: "dev-managed" | "managed",
    linkedPath: string | undefined,
    branch: string | undefined,
    allServices = false,
  ): Promise<void> {
    const serviceKeys = Object.keys(manifest?.services ?? {});
    let addresses: string[];
    if (allServices) {
      addresses = [repoName];
    } else if (serviceKeys.length === 0) {
      addresses = [repoName];
    } else if (serviceKeys.length === 1) {
      addresses = [repoName];
    } else {
      const all = serviceKeys.map((s) =>
        s === repoName ? repoName : `${repoName}/${s}`,
      );
      addresses = await cliPrompts.promptSelectServices(
        all,
        `Add which services to project "${ws.name}"?`,
        true,
      );
    }

    if (addresses.length === 0) {
      console.log(chalk.yellow("\n  No services selected.\n"));
      return;
    }

    const file = readWorkspacesFile();
    const svcEntries = file.workspaces[ws.name].services;
    let hadAutostartOff = false;
    for (const key of Object.keys(svcEntries)) {
      if (key === repoName || key.startsWith(`${repoName}/`)) {
        if (svcEntries[key].autostart === false) hadAutostartOff = true;
        delete svcEntries[key];
      }
    }
    for (const addr of addresses) {
      svcEntries[addr] = {
        mode,
        ...(mode === "dev-managed" && linkedPath ? { path: linkedPath } : {}),
        ...(mode === "managed" && branch ? { branch } : {}),
        ...(hadAutostartOff ? { autostart: false } : {}),
      };
    }
    writeWorkspacesFile(file);

    console.log(chalk.green(`\n  ✓ Added to project "${ws.name}":\n`));
    for (const addr of addresses) {
      const detail =
        mode === "managed"
          ? chalk.gray(`managed  branch: ${branch ?? "main"}`)
          : chalk.gray(`dev-managed   path: ${linkedPath ?? ""}`);
      console.log(`    ${chalk.bold(addr)}  ${detail}`);
    }
    console.log();
  }

  protected async cmdRelocate(args: string[]): Promise<void> {
    const usage = `${product().cli} relocate <repo> <path> [--dry-run] [--force] [-w <project>]`;
    if (args.includes("-h") || args.includes("--help")) {
      console.log(
        `\n  ${usage}\n\n` +
          "  A checkout moved: point every project's dev-managed entries for\n" +
          "  <repo> at <path>. Refuses a missing path, one whose manifest\n" +
          "  name or GitHub remote names a different repo, and one where\n" +
          "  neither names this repo (--force accepts that last). --dry-run shows\n" +
          "  the changes without writing. -w limits it to that project.\n" +
          "  Focus and the active set never change.\n",
      );
      return;
    }
    const dryRun = args.includes("--dry-run") || args.includes("-n");
    const force = args.includes("--force");
    const unknown = args.find(
      (a) => a.startsWith("-") && !["--dry-run", "-n", "--force"].includes(a),
    );
    const positional = args.filter((a) => !a.startsWith("-"));
    if (unknown || positional.length !== 2) {
      console.error(
        chalk.red(
          `\n  ❌ ${unknown ? `Unknown flag: ${unknown}` : "Need a repo and a path"}.\n     Usage: ${usage}\n`,
        ),
      );
      process.exitCode = 1;
      return;
    }
    const [repoName, rawPath] = positional;
    const { existsSync, statSync } = await import("fs");
    const newPath = nodePath.resolve(rawPath);
    const fail = (msg: string) => {
      console.error(chalk.red(`\n  ❌ ${msg}\n`));
      process.exitCode = 1;
    };
    const file = readWorkspacesFile();
    const only = process.env.DEN_WORKSPACE_OVERRIDE;
    const names = only ? [only] : Object.keys(file.workspaces);
    const belongs = (key: string) =>
      key === repoName || key.startsWith(`${repoName}/`);
    if (
      !names.some((ws) =>
        Object.keys(file.workspaces[ws]?.services ?? {}).some(belongs),
      )
    ) {
      fail(
        `"${repoName}" is not in ${only ? `project "${only}"` : "any project"}.`,
      );
      return;
    }
    if (!existsSync(newPath) || !statSync(newPath).isDirectory()) {
      fail(`Path does not exist: ${newPath}`);
      return;
    }

    const manifest = readManifest(newPath);
    const leaf = repoName.split("/").pop() ?? repoName;
    if (
      manifest?.name &&
      manifest.name !== repoName &&
      manifest.name !== leaf
    ) {
      fail(
        `${newPath} holds "${manifest.name}", not "${repoName}" (its manifest name).`,
      );
      return;
    }
    const catalogGh = readCatalog()[repoName]?.gh?.trim();
    const coords = getGitHubCoords(newPath);
    const remote = coords ? `${coords.owner}/${coords.repo}` : undefined;
    if (
      catalogGh &&
      remote &&
      catalogGh.toLowerCase() !== remote.toLowerCase()
    ) {
      fail(
        `${newPath} is a checkout of ${remote}; the catalog has "${repoName}" as ${catalogGh}.`,
      );
      return;
    }
    const identified =
      manifest?.name === repoName ||
      manifest?.name === leaf ||
      (!!catalogGh &&
        !!remote &&
        catalogGh.toLowerCase() === remote.toLowerCase()) ||
      (!catalogGh && coords?.repo.toLowerCase() === leaf.toLowerCase());
    if (!identified && !force) {
      fail(
        `Nothing at ${newPath} says it is "${repoName}": no manifest named ` +
          `"${leaf}" and no GitHub remote ${catalogGh || `…/${leaf}`}.\n` +
          `     If it is, say so: ${product().cli} relocate ${repoName} ${rawPath} --force${dryRun ? " --dry-run" : ""}${only ? ` -w ${only}` : ""}`,
      );
      return;
    }

    const changes: { ws: string; addr: string; from: string }[] = [];
    const managed: { ws: string; addr: string }[] = [];
    for (const ws of names) {
      const entries = file.workspaces[ws]?.services ?? {};
      for (const [addr, entry] of Object.entries(entries)) {
        if (!belongs(addr)) continue;
        if (entry.mode !== "dev-managed") {
          managed.push({ ws, addr });
          continue;
        }
        if (entry.path && nodePath.resolve(entry.path) === newPath) continue;
        changes.push({ ws, addr, from: entry.path ?? "(default)" });
        if (!dryRun) entry.path = newPath;
      }
    }

    if (changes.length > 0 && !dryRun) writeWorkspacesFile(file);

    const verb = dryRun ? "Would point" : "Pointed";
    if (changes.length === 0) {
      console.log(
        chalk.gray(
          `\n  Nothing to change: "${repoName}" is already at ${newPath}.`,
        ),
      );
    } else {
      console.log(chalk.green(`\n  ✓ ${verb} at ${newPath}:\n`));
      for (const c of changes) {
        console.log(
          `    ${chalk.bold(c.addr)}  ${chalk.gray(`${c.ws}   was ${c.from}`)}`,
        );
      }
    }
    for (const m of managed) {
      console.log(
        chalk.gray(
          `    ${m.addr}  ${m.ws}   managed (Den's clone): left alone`,
        ),
      );
    }
    console.log();
  }

  protected async cmdUseMode(
    args: string[],
    mode: "dev-managed" | "managed",
  ): Promise<void> {
    const repoArg = args.find((a) => !a.startsWith("-"));
    const alias = loadAliasResolver();
    let repo: string | undefined;
    let cwdRoot: string | undefined;
    if (repoArg) {
      const resolved = alias.resolve(repoArg);
      repo =
        resolved && alias.knownRepos.has(resolved)
          ? resolved
          : alias.knownRepos.has(repoArg)
            ? repoArg
            : undefined;
      if (!repo) {
        console.log(chalk.red(`\n  Unknown repo: ${repoArg}\n`));
        return;
      }
    } else {
      const cwd = resolveCwdRepo(alias);
      if (!cwd) {
        console.log(
          chalk.red(
            "\n  Not inside a known repo — run from a repo folder or pass a repo name.\n",
          ),
        );
        return;
      }
      repo = cwd.repo;
      cwdRoot = cwd.root;
    }

    if (mode === "dev-managed") {
      const localPath = cwdRoot ?? nodePath.join(getReposRoot(), repo);
      if (!fs.existsSync(localPath)) {
        console.log(
          chalk.red(`\n  No local checkout found at ${localPath}.`) +
            chalk.gray(
              `\n  Clone it there first, or use '${product().cli} register' to set a custom path.\n`,
            ),
        );
        return;
      }
      this.switchRepoMode(repo, "dev-managed", localPath, undefined);
    } else {
      const branch =
        args.find((a) => a.startsWith("--branch="))?.split("=")[1] ?? "main";
      this.switchRepoMode(repo, "managed", undefined, branch);
    }
  }

  private switchRepoMode(
    repoName: string,
    mode: "dev-managed" | "managed",
    linkedPath: string | undefined,
    branch: string | undefined,
  ): void {
    const ws = getActiveWorkspace();
    if (!ws) {
      console.log(chalk.red("\n  No active project.\n"));
      return;
    }
    const file = readWorkspacesFile();
    const wsFile = file.workspaces[ws.name];
    if (!wsFile) {
      console.log(chalk.red(`\n  Project "${ws.name}" not found.\n`));
      return;
    }
    if (!wsFile.services) wsFile.services = {};
    const svcEntries = wsFile.services;
    let keys = Object.keys(svcEntries).filter(
      (k) => k === repoName || k.startsWith(`${repoName}/`),
    );
    const added = keys.length === 0;
    if (added) keys = [repoName];
    for (const k of keys) {
      const keepOff = svcEntries[k]?.autostart === false;
      svcEntries[k] = {
        mode,
        ...(mode === "dev-managed" && linkedPath ? { path: linkedPath } : {}),
        ...(mode === "managed" ? { branch: branch ?? "main" } : {}),
        ...(keepOff ? { autostart: false } : {}),
      };
    }
    writeWorkspacesFile(file);

    const detail =
      mode === "dev-managed"
        ? `dev-managed → ${linkedPath}`
        : `managed (branch: ${branch ?? "main"})`;
    console.log(chalk.green(`\n  ✓ ${chalk.bold(repoName)} is now ${detail}`));
    console.log(
      chalk.gray(
        `    services: ${keys.join(", ")}${added ? "  (added to project)" : ""}`,
      ),
    );
    const revert =
      mode === "dev-managed"
        ? `${product().cli} use-managed ${repoName}`
        : `${product().cli} use-local ${repoName}`;
    console.log(chalk.gray(`    revert: ${revert}\n`));
  }

  protected async cmdWorkspace(args: string[]): Promise<void> {
    const sub = args[0];
    const file = readWorkspacesFile();
    const activeSet = new Set(file.active);
    const focus = file.focus ?? file.active[0];

    switch (sub) {
      case "list": {
        const only = orgFlag(args.slice(1));
        const { resolved, warnings } = orgListRows();
        const orgOfWs = new Map(resolved.map((w) => [w.workspace, w.org]));
        const shown = Object.entries(file.workspaces).filter(
          ([name]) => !only || sameOrg(orgOfWs.get(name) ?? null, only),
        );
        const nsRows = new Map(
          stackNamespaceRows(shown.map(([n]) => n)).map((r) => [
            r.workspace,
            r,
          ]),
        );
        const nsCol = [...nsRows.values()].some((r) => r.differs || r.error);
        const table = newTable({
          head: [
            "Project",
            "Org",
            "Active",
            "Services",
            "Type",
            ...(nsCol ? ["Stacks"] : []),
          ],
          style: { head: ["cyan"] },
        });
        for (const [name, cfg] of shown) {
          const ns = nsRows.get(name);
          table.push([
            chalk.bold(name) + (name === focus ? " (default)" : ""),
            orgOfWs.get(name) ?? chalk.gray("none"),
            activeSet.has(name) ? chalk.green("✓") : "",
            Object.keys(cfg.services).join(", ") || chalk.gray("none"),
            cfg.directory ? chalk.magenta("feature") : chalk.blue("standard"),
            ...(nsCol
              ? [
                  ns?.error
                    ? chalk.red("invalid")
                    : ns?.differs
                      ? `${ns.stack_namespace} ${chalk.gray(`(${ns.source})`)}`
                      : chalk.gray(ns?.default ?? ""),
                ]
              : []),
          ]);
        }
        console.log(table.toString());
        printOrgWarnings(
          [...nsRows.values()].flatMap((r) =>
            r.error ? [`project ${r.workspace}: ${r.error}`] : r.warnings,
          ),
        );
        if (only && shown.length === 0)
          console.log(chalk.yellow(`  No project in org ${only}.`));
        const names = new Set(shown.map(([n]) => n));
        printOrgWarnings(
          warnings.filter((w) =>
            [...names].some((n) => w.startsWith(`project ${n}:`)),
          ),
        );
        break;
      }
      case "activate": {
        const name = args[1];
        if (!name) {
          console.log(
            chalk.red(`Usage: ${product().cli} workspace activate <name>`),
          );
          return;
        }
        if (refuseAgentWorkspace("activate")) return;
        if (
          await workspaceThroughServer(
            "activate",
            name,
            `Activated project: ${chalk.bold(name)}`,
          )
        )
          break;
        activateWorkspace(name);
        console.log(
          chalk.green(`\n  ✓ Activated project: ${chalk.bold(name)}\n`),
        );
        break;
      }
      case "deactivate": {
        const name = args[1];
        if (!name) {
          console.log(
            chalk.red(`Usage: ${product().cli} workspace deactivate <name>`),
          );
          return;
        }
        if (refuseAgentWorkspace("deactivate")) return;
        if (
          await workspaceThroughServer(
            "deactivate",
            name,
            `Deactivated project: ${chalk.bold(name)}`,
          )
        )
          break;
        deactivateWorkspace(name);
        const releases = await releaseWorkspaceDaemons(name, (line) =>
          console.log(chalk.gray(`    ${line}`)),
        );
        console.log(
          chalk.green(`\n  ✓ Deactivated project: ${chalk.bold(name)}`),
        );
        for (const release of releases) {
          switch (release.outcome) {
            case "detached":
              console.log(
                chalk.gray(
                  `    ${release.address} — still running for [${release.remaining.join(", ")}]`,
                ),
              );
              break;
            case "stopped":
              console.log(chalk.gray(`    ${release.address} — stopped`));
              break;
            case "stop-failed":
              console.log(
                chalk.yellow(
                  `    ${release.address} — stop failed; run \`${product().cli} down --force ${release.address}\``,
                ),
              );
              break;
            default: {
              const _exhaustive: never = release.outcome;
              throw new Error(`unhandled release outcome: ${_exhaustive}`);
            }
          }
        }
        let up: ReturnType<typeof runningComposeProjects> | undefined;
        const running = () =>
          up === undefined ? (up = runningComposeProjects()) : up;
        const stacks = runningWorkspaceStacks(name, running);
        const heldBy = new Map<string, string[]>();
        if (stacks?.length)
          for (const other of getActiveWorkspaces())
            for (const s of runningWorkspaceStacks(other, running) ?? [])
              heldBy.set(s.project, [...(heldBy.get(s.project) ?? []), other]);
        const stacksNote = composeStacksNotice(product().cli, stacks, heldBy);
        if (stacksNote) console.log(chalk.yellow(`    ${stacksNote}`));
        console.log("");
        break;
      }
      case "focus": {
        const name = args[1];
        if (!name) {
          console.log(
            chalk.red(`Usage: ${product().cli} workspace focus <name>`),
          );
          return;
        }
        setFocusedWorkspace(name);
        console.log(
          chalk.green(`\n  ✓ Focused project: ${chalk.bold(name)}\n`),
        );
        break;
      }
      case "use": {
        const name = args[1];
        if (!name) {
          console.log(
            chalk.red(`Usage: ${product().cli} workspace use <name>`),
          );
          return;
        }
        setActiveWorkspace(name);
        console.log(
          chalk.green(
            `\n  ✓ Activated and focused project: ${chalk.bold(name)}\n`,
          ),
        );
        break;
      }
      case "seed": {
        await this.seedDefaultWorkspaceFlow("init", args.includes("--reset"));
        break;
      }
      case "create": {
        const name =
          args[1] ??
          (await cliPrompts.promptForWorkspaceName(
            Object.keys(file.workspaces),
          ));
        const refusal = workspaceNameRefusal(name, file.workspaces);
        if (refusal) {
          console.log(chalk.yellow(`\n  ${refusal}.\n`));
          return;
        }
        if (refuseAgentWorkspace("create")) return;
        if (
          await workspaceThroughServer(
            "create",
            name,
            `Created project: ${chalk.bold(name)}`,
          )
        )
          break;
        const slug = createWorkspace(name, { services: {} });
        console.log(
          chalk.green(
            `\n  ✓ Created project: ${chalk.bold(name)}${slug !== name ? ` (${slug})` : ""}`,
          ),
        );
        console.log(
          chalk.gray(`    Edit config/local/workspaces.yml to add services\n`),
        );
        break;
      }
      case "delete": {
        const name = args[1] ? resolveWorkspaceInput(args[1]) : args[1];
        if (!name) {
          console.log(
            chalk.red(`Usage: ${product().cli} workspace delete <name>`),
          );
          return;
        }
        if (refuseAgentWorkspace("delete")) return;
        const kept = workspaceAgentsRefusal(name);
        if (kept) {
          console.log(chalk.red(`\n  ${kept}\n`));
          process.exitCode = 1;
          return;
        }
        const yes = args.includes("--yes") || args.includes("-y");
        const choice: DeleteChoice = {
          deleteFiles: args.includes("--delete-files"),
          deleteUnpushed: args.includes("--delete-unpushed"),
        };
        if (!yes && !process.stdin.isTTY) {
          console.log(
            chalk.red(
              `\n  Deleting a project asks first, and there is no terminal to ask in. Add --yes: ${product().cli} workspace delete ${JSON.stringify(args[1])} --yes\n`,
            ),
          );
          process.exitCode = 2;
          return;
        }
        const confirmed =
          yes ||
          (await cliPrompts.confirm(
            choice.deleteFiles
              ? `Delete project "${name}" and its files in ${product().workspacesDir}/${name}/?`
              : `Delete project "${name}"? Its files stay on disk (add --delete-files to remove them).`,
            false,
          ));
        if (!confirmed) return;
        if (
          await workspaceThroughServer(
            "delete",
            name,
            `Deleted project: ${name}`,
            choice,
          )
        )
          break;
        if (choice.deleteFiles) {
          try {
            deleteWorkspaceDirectory(name, {
              deleteUnpushed: choice.deleteUnpushed === true,
            });
          } catch (e) {
            if (!(e instanceof UnpushedWorkError)) throw e;
            console.log(chalk.red(`\n  ${e.message}; nothing was changed.`));
            printUnpushed({ directory: e.work });
            process.exitCode = 1;
            return;
          }
        }
        deleteWorkspaceConfig(name);
        console.log(chalk.green(`\n  ✓ Deleted project: ${name}\n`));
        break;
      }
      case "code": {
        const name = args[1] ?? focus;
        const wsCfg = file.workspaces[name];
        if (!wsCfg) {
          console.log(chalk.red(`  Project "${name}" not found\n`));
          return;
        }
        const editor = readUserConfig().editor ?? "";
        const vscodeLike = new Set(["vscode", "cursor"]);
        const jetbrains = new Set(["webstorm", "idea"]);
        const catalog = readCatalog();

        if (vscodeLike.has(editor)) {
          const wsFilePath = generateVSCodeWorkspace(name, wsCfg, catalog);
          console.log(chalk.green(`\n  ✓ ${wsFilePath}\n`));
          try {
            execSync(
              `${editor === "cursor" ? "cursor" : "code"} "${wsFilePath}"`,
              { stdio: "ignore" },
            );
          } catch {
            console.log(chalk.gray(`  Run: code "${wsFilePath}"\n`));
          }
        } else if (jetbrains.has(editor)) {
          syncJetBrainsWorkspaceSymlinks(file);
          const wsDir = wsCfg.directory
            ? nodePath.resolve(getDistRoot(), wsCfg.directory)
            : nodePath.join(DEN_WORKSPACES_DIR, name);
          console.log(chalk.green(`\n  ✓ ${wsDir}\n`));
          try {
            execSync(`${editor} "${wsDir}"`, { stdio: "ignore" });
          } catch {
            console.log(chalk.gray(`  Run: ${editor} "${wsDir}"\n`));
          }
        } else {
          console.log(
            chalk.yellow(
              `\n  ⚠ No project-level open support for editor "${editor || "(none set)"}".\n` +
                `    Open individual repos from the graph or: ${product().cli} settings → set editor\n`,
            ),
          );
        }
        break;
      }
      default:
        console.log(
          chalk.gray(
            `Usage: ${product().cli} workspace <${WORKSPACE_SUBCOMMANDS.map((c) => c.name).join("|")}> [name]`,
          ),
        );
    }
  }

  protected async cmdSync(args: string[]): Promise<void> {
    const allServices = getWorkspaceServices();
    if (allServices.length === 0) {
      console.log(chalk.yellow("\n  No services in active project to sync.\n"));
      return;
    }

    const seen = new Set<string>();
    const targets = allServices.filter((s) => {
      if (
        args.length > 0 &&
        !args.includes(s.address) &&
        !args.includes(s.repoName)
      )
        return false;
      if (seen.has(s.repoPath)) return false;
      seen.add(s.repoPath);
      return true;
    });

    const missing = [
      ...new Set(
        targets
          .filter((s) => s.mode === "managed" && !fs.existsSync(s.repoPath))
          .map((s) => s.repoName),
      ),
    ];
    if (missing.length > 0) {
      console.log(
        chalk.cyan(
          `\n  Cloning ${plural(missing.length, "managed repo")} not on disk yet: ${missing.join(", ")}`,
        ),
      );
      await this.ensureManagedClonesFor(missing);
    }

    console.log();
    for (const svc of targets) {
      const spinner = ora(`Checking ${chalk.bold(svc.repoName)}...`).start();
      const behind = checkBehindCount(svc.repoPath);
      spinner.stop();

      if (behind === -1) {
        console.log(
          chalk.gray(`  ${svc.repoName}: unable to check (no upstream?)`),
        );
        continue;
      }
      if (behind === 0) {
        console.log(chalk.green(`  ✓ ${svc.repoName}: up to date`));
        continue;
      }

      const label =
        svc.mode === "dev-managed"
          ? chalk.blue("[dev-managed]")
          : chalk.magenta("[managed]");
      console.log(
        chalk.yellow(
          `  ${svc.repoName} ${label}: ${behind} commit${behind === 1 ? "" : "s"} behind`,
        ),
      );

      if (svc.mode === "dev-managed") {
        console.log(chalk.gray(`    Dev-managed — pull in your own checkout.`));
        continue;
      }

      const pullSpinner = ora(`Pulling ${svc.repoName}...`).start();
      try {
        pullRepo(svc.repoPath);
        pullSpinner.succeed(`Pulled ${svc.repoName}`);
      } catch (e) {
        pullSpinner.fail(
          `Failed to pull ${svc.repoName}: ${(e as Error).message}`,
        );
      }
    }
    console.log();
  }
}

function workspaceAgentsRefusal(name: string): string | null {
  let ids: string[];
  try {
    ids = listRecords(getStateDir())
      .filter((r) => r.workspace === name)
      .map((r) => r.id);
  } catch {
    return null;
  }
  if (!ids.length) return null;
  const cli = product().cli;
  return (
    `Project "${name}" has ${ids.length === 1 ? "an agent" : `${ids.length} agents`} (${ids.join(", ")}). ` +
    `Move ${ids.length === 1 ? "it" : "them"} first (${cli} agents move <id> -w <project>), ` +
    `or stop and remove ${ids.length === 1 ? "it" : "them"} (${cli} agents stop <id>, ${cli} agents rm <id>).`
  );
}
