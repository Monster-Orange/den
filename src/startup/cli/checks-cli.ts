import type {
  ValidationResult,
  Pillar,
  Environment,
} from "../../shared/types/index.js";
import chalk from "chalk";
import { plural } from "../../shared/plural.js";
import { DenCliHelp } from "./help-cli.js";
import { cliPrompts } from "../../ui/cli/prompts.js";
import { envSelector } from "../../shared/environment/env-selector.js";
import { resolvePerformanceModules } from "../../ui/cli/module-selection.js";
import { moduleScanner } from "../../shared/test-discovery/module-scanner.js";
import { testRunner } from "../../ui/cli/test-runner.js";
import { engineBin } from "../../shared/engine.js";
import { getDistRoot, getInvokeCwd } from "../../shared/paths.js";
import { spinner as ora } from "../../ui/cli/spinner.js";
import { resultsViewer } from "../../ui/cli/results-viewer.js";
import {
  assertDenConfigValid,
  waiveInvalidOrgs,
  mergeUserConfig,
  readUserConfig,
} from "../../shared/den-config.js";
import { isConfigError } from "../../shared/config-error.js";
import { product } from "../../shared/product.js";
import {
  validateManifestLayers,
  validateManifest,
} from "../../shared/manifest/validate-manifest.js";
import * as fs from "fs";
import * as nodePath from "path";
import { validateAll, validateAllFailed } from "../../ui/cli/validate-all.js";
import { heldManifestsDir } from "../../shared/manifest/read-manifest.js";

function resolveCliBaseApiUrl(explicitBaseApiUrl?: string): string | undefined {
  return (
    explicitBaseApiUrl?.trim() ||
    process.env.BASE_URL ||
    process.env.BASE_API_URL ||
    undefined
  );
}

function printValidation(
  label: string,
  result: ValidationResult,
  layer?: string,
): void {
  const tag = layer ? `${layer}, ` : "";
  if (result.valid && result.warnings.length === 0) {
    console.log(
      chalk.green(`  ✓  ${label}`) +
        chalk.gray(`  (${tag}v${result.version}, no issues)`),
    );
  } else if (result.valid) {
    console.log(
      chalk.yellow(`  ⚠  ${label}`) +
        chalk.gray(
          `  (${tag}v${result.version}, ${plural(result.warnings.length, "warning")})`,
        ),
    );
  } else {
    console.log(
      chalk.red(`  ✗  ${label}`) +
        chalk.gray(
          `  (${tag}v${result.version}, ${plural(result.errors.length, "error")}${result.warnings.length > 0 ? `, ${plural(result.warnings.length, "warning")}` : ""})`,
        ),
    );
  }

  for (const err of result.errors) {
    const path = err.path ? chalk.gray(err.path) + "  " : "";
    console.log(`  ${chalk.red("ERROR")}   ${path}${err.message}`);
    if (err.suggestion) {
      console.log(`            ${chalk.gray("→ " + err.suggestion)}`);
    }
  }
  for (const warn of result.warnings) {
    const path = warn.path ? chalk.gray(warn.path) + "  " : "";
    console.log(`  ${chalk.yellow("WARNING")} ${path}${warn.message}`);
    if (warn.suggestion) {
      console.log(`            ${chalk.gray("→ " + warn.suggestion)}`);
    }
  }
}

export class DenCliChecks extends DenCliHelp {
  protected async interactiveMode(): Promise<void> {
    let running = true;

    while (running) {
      try {
        const action = await cliPrompts.promptForMainAction();

        switch (action) {
          case "run":
            await this.runTestsInteractive();
            break;

          case "results":
            await this.openHtmlReport();
            break;

          case "exit":
            running = false;
            console.log(chalk.cyan("\n👋 Goodbye!\n"));
            break;
        }
      } catch (error) {
        if ((error as { isTtyError?: boolean }).isTtyError) {
          console.error(
            chalk.red("Prompt could not be rendered in this environment"),
          );
          process.exit(1);
        } else {
          console.error(chalk.red(`\n❌ Error: ${(error as Error).message}\n`));
        }
      }
    }
  }

  private async runTestsInteractive(): Promise<void> {
    const pillar = await cliPrompts.promptForPillar();

    const module = await cliPrompts.promptForModule(pillar);

    if (module === "back") {
      return;
    }

    let smokeCollection: string | undefined;
    if (pillar === "smoke" && module !== null) {
      const collection = await cliPrompts.promptForSmokeCollection(module);
      if (collection === "back") {
        return;
      }
      smokeCollection = collection ?? undefined;
    }

    const environment = await cliPrompts.promptForEnvironment();

    try {
      await envSelector.loadEnvironment(environment);
    } catch (error) {
      console.log(
        chalk.red(`\n❌ Environment config not found for: ${environment}\n`),
      );
      return;
    }

    try {
      const modules =
        pillar === "performance"
          ? resolvePerformanceModules({
              availableModules: await moduleScanner.scanModules("performance"),
              selectedModule: module,
            })
          : module
            ? [module]
            : undefined;

      await testRunner.runTests({
        pillar,
        environment,
        modules,
        smokeCollection,
        baseApiUrl: resolveCliBaseApiUrl(),
      });
    } catch (error) {
      console.error(
        chalk.red(`\n❌ Test execution failed: ${(error as Error).message}\n`),
      );
    }
  }

  protected async runTestsCommand(args: string[]): Promise<void> {
    const pillarArg = args.find((arg) => arg.startsWith("--pillar="));
    const envArg = args.find((arg) => arg.startsWith("--environment="));
    const moduleArgs = args
      .filter((arg) => arg.startsWith("--module="))
      .map((arg) => arg.split("=")[1])
      .filter(Boolean);
    const repoArg = args.find((arg) => arg.startsWith("--repo="));
    const baseApiUrlArg = args.find((arg) => arg.startsWith("--baseApiUrl="));
    const useLocalCheckout = args.includes("--use-local-checkout");

    if (pillarArg && envArg) {
      const pillar = pillarArg.split("=")[1] as Pillar;
      const environment = envArg.split("=")[1] as Environment;
      const baseApiUrl = baseApiUrlArg?.split("=")[1];

      let modules: string[] | undefined;
      if (pillar === "performance") {
        if (moduleArgs.length > 0) {
          modules = moduleArgs;
        } else {
          modules = resolvePerformanceModules({
            availableModules: await moduleScanner.scanModules("performance"),
            selectedModule: null,
            repoName: repoArg?.split("=")[1] ?? null,
          });
        }
      } else {
        modules = moduleArgs.length > 0 ? moduleArgs : undefined;
      }

      try {
        const r = await testRunner.runTests({
          pillar,
          environment,
          modules,
          baseApiUrl: resolveCliBaseApiUrl(baseApiUrl),
          useLocalCheckout,
        });
        if (!r.success) process.exitCode = r.exitCode || 1;
      } catch (error) {
        console.error(
          chalk.red(
            `\n❌ Test execution failed: ${(error as Error).message}\n`,
          ),
        );
        process.exit(1);
      }

      return;
    }

    await this.runTestsInteractive();
  }

  private async openHtmlReport(): Promise<void> {
    console.log(chalk.cyan("\n📊 Opening interactive test report...\n"));

    const { spawn } = await import("child_process");

    const reportProcess = spawn(
      engineBin("playwright"),
      ["show-report", "playwright-report"],
      {
        cwd: getDistRoot(),
        stdio: "inherit",
      },
    );

    await new Promise<void>((resolve, reject) => {
      reportProcess.on("close", (code) => {
        if (code === 0) {
          resolve();
        } else if (code === 1) {
          console.log(chalk.yellow("\n⚠️  No test report found."));
          console.log(chalk.gray("Run some tests first:\n"));
          console.log(chalk.cyan("  make test-basic    # Run basic tests"));
          console.log(chalk.cyan("  make test-auth     # Run auth tests"));
          console.log(
            chalk.cyan("  make test          # Interactive test runner\n"),
          );
          resolve();
        } else {
          reject(new Error(`Report viewer exited with code ${code}`));
        }
      });

      reportProcess.on("error", (error) => {
        reject(error);
      });
    });
  }

  private async viewResultsInteractive(): Promise<void> {
    const days = await cliPrompts.promptForResultsDays();

    const spinner = ora("Loading results...").start();

    try {
      spinner.stop();
      await resultsViewer.displaySummary(days);
    } catch (error) {
      spinner.fail(chalk.red("Failed to load results"));
      throw error;
    }
  }

  protected async viewResultsCommand(): Promise<void> {
    await this.viewResultsInteractive();
  }

  protected async cmdValidate(args: string[]): Promise<void> {
    try {
      assertDenConfigValid();
    } catch (e) {
      if (!isConfigError(e)) throw e;
      console.error(chalk.red(`\n  ✗ ${product().configFile} is invalid:`));
      const issues = e.issues.length
        ? e.issues
        : [{ file: product().configFile, key: "", message: e.message }];
      for (const i of issues)
        console.error(
          chalk.red(`  ✗ ${i.file}  ${chalk.bold(i.key)}  ${i.message}`),
        );
      process.exitCode = 1;
      waiveInvalidOrgs();
    }
    try {
      const { secretsConfigWarnings } =
        await import("../../shared/secrets/index.js");
      for (const w of secretsConfigWarnings())
        console.warn(chalk.yellow(`\n  ⚠  ${w.replace(/\n/g, "\n     ")}`));
    } catch {
      /* empty */
    }
    {
      const { hasEdgeBlock, readEdgeConfig } =
        await import("../../shared/edge/config.js");
      const { edgeTlsWarnings, tlsStrategyFor, warnImplicitTlsOnce } =
        await import("../../shared/edge/tls.js");
      let edge: ReturnType<typeof readEdgeConfig> | null = null;
      try {
        if (hasEdgeBlock()) edge = readEdgeConfig();
      } catch (e) {
        console.error(chalk.red(`\n  ✗  edge: ${(e as Error).message}`));
        process.exitCode = 1;
      }
      if (edge) {
        const warn = (w: string) => console.warn(chalk.yellow(`\n  ⚠  ${w}`));
        warnImplicitTlsOnce(edge, warn);
        for (const w of edgeTlsWarnings(edge))
          if (edge.tlsFrom !== "implicit") warn(w);
        const d = tlsStrategyFor(edge).detect();
        if (!d.available) warn(`edge.tls ${edge.tls.strategy}: ${d.reason}`);
        const { edgeAccessWarnings } =
          await import("../../shared/edge/access-sweep.js");
        for (const w of edgeAccessWarnings(edge)) warn(w);
      }
    }
    {
      const {
        fixturePersonOffInstallWarning,
        ignoredConfigWarning,
        readWebAuthConfig,
      } = await import("../../shared/web/web-session.js");
      try {
        const cfg = readWebAuthConfig(getDistRoot(), product().configFile);
        for (const w of [
          ignoredConfigWarning(cfg),
          fixturePersonOffInstallWarning(cfg),
        ])
          if (w) console.warn(chalk.yellow(`\n  ⚠  ${w}`));
      } catch (e) {
        console.error(chalk.red(`\n  ✗  web: ${(e as Error).message}`));
        process.exitCode = 1;
      }
    }
    {
      const { readAgentsConfig, readSessionsConfig } =
        await import("../../shared/den-config.js");
      for (const read of [readAgentsConfig, readSessionsConfig])
        try {
          read();
        } catch (e) {
          console.error(chalk.red(`\n  ✗  ${(e as Error).message}`));
          process.exitCode = 1;
        }
    }
    const positional = args.filter((a) => !a.startsWith("-"));
    const held = args.includes("--held");
    if (held || (positional.length === 0 && this.invokedInDistRoot())) {
      this.validateEverything(held);
      return;
    }
    const target = positional[0] ?? getInvokeCwd();
    const fs = await import("fs");
    const nodePath = await import("path");

    let input: string;
    if (target.startsWith("http://") || target.startsWith("https://")) {
      const { default: https } = await import("https");
      const { default: http } = await import("http");
      const fetcher = target.startsWith("https://") ? https : http;
      input = await new Promise<string>((resolve, reject) => {
        const req = fetcher.get(target, (res) => {
          if (res.statusCode && res.statusCode >= 400) {
            res.resume();
            reject(new Error(`HTTP ${res.statusCode} fetching ${target}`));
            return;
          }
          let data = "";
          res.on("data", (c: Buffer) => (data += c));
          res.on("end", () => resolve(data));
          res.on("error", reject);
        });
        req.on("error", reject);
      });
    } else {
      const isDir = fs.existsSync(target) && fs.lstatSync(target).isDirectory();
      if (isDir) {
        const layered = validateManifestLayers(nodePath.resolve(target));
        if (layered.layers.length > 0) {
          console.log();
          for (const l of layered.layers)
            printValidation(
              chalk.bold(l.file ?? "merged"),
              l.result,
              l.layer === "merged" ? "merged" : l.layer,
            );
          console.log();
          if (!layered.valid) process.exit(1);
          return;
        }
      }
      const filePath = isDir
        ? nodePath.join(target, `${product().manifestYml}`)
        : target;

      if (!fs.existsSync(filePath)) {
        console.error(chalk.red(`\n  ✗ File not found: ${filePath}\n`));
        process.exit(1);
      }
      input = fs.readFileSync(filePath, "utf-8") as string;
    }

    const result = validateManifest(input);
    const label = chalk.bold(
      target.startsWith("http") ? target : nodePath.resolve(target),
    );

    console.log();
    printValidation(label, result);
    console.log();
    if (!result.valid) process.exit(1);
  }

  private invokedInDistRoot(): boolean {
    const real = (p: string) => {
      try {
        return fs.realpathSync(nodePath.resolve(p));
      } catch {
        return nodePath.resolve(p);
      }
    };
    return (
      real(getInvokeCwd()) === real(getDistRoot()) &&
      !fs.existsSync(nodePath.join(getDistRoot(), product().manifestYml))
    );
  }

  private validateEverything(held: boolean): void {
    const results = validateAll({ held, validate: validateManifestLayers });
    console.log();
    if (results.length === 0) {
      console.log(
        chalk.yellow(
          held
            ? `  No manifests in ${heldManifestsDir()}.`
            : "  No repos in any project and no held manifests.",
        ),
      );
      console.log();
      return;
    }
    const width = Math.max(...results.map((r) => r.repo.length));
    for (const r of results) {
      const where = r.checkout ?? "manifests/";
      const ws = r.workspaces.length ? `  [${r.workspaces.join(", ")}]` : "";
      const note = r.note ? `  (${r.note})` : "";
      const head = `${r.repo.padEnd(width)}  ${r.source.padEnd(15)} ${where}${ws}${note}`;
      if (r.missing) {
        console.log(chalk.yellow(`  ⚠  ${head}`));
        continue;
      }
      const warnings = r.result.layers.reduce(
        (n, l) => n + l.result.warnings.length,
        0,
      );
      if (r.result.valid && warnings === 0) {
        console.log(chalk.green(`  ✓  ${head}`));
        continue;
      }
      console.log(
        r.result.valid
          ? chalk.yellow(`  ⚠  ${head}`)
          : chalk.red(`  ✗  ${head}`),
      );
      for (const l of r.result.layers)
        if (!l.result.valid || l.result.warnings.length)
          printValidation(
            `    ${l.file ?? "merged"}`,
            l.result,
            l.layer === "merged" ? "merged" : l.layer,
          );
    }
    const failed = results.filter((r) => !r.missing && !r.result.valid).length;
    const missing = results.filter((r) => r.missing).length;
    console.log();
    console.log(
      `  ${plural(results.length, held ? "manifest" : "repo")}: ${failed ? chalk.red(`${failed} failed`) : chalk.green("all valid")}` +
        (missing ? chalk.yellow(`, ${missing} with no manifest to check`) : ""),
    );
    console.log();
    if (validateAllFailed(results)) process.exitCode = 1;
  }

  protected async cmdLocalDev(arg?: string): Promise<void> {
    if (arg === "on" || arg === "off") {
      const enabled = arg === "on";
      mergeUserConfig({ local_dev: enabled });
      console.log(
        chalk.green(
          `\n  ✓ Local dev experience ${enabled ? "enabled" : "disabled"}.\n`,
        ) +
          chalk.gray(
            `    Restart the web server for the change to take effect.\n`,
          ),
      );
      return;
    }

    const current = readUserConfig().local_dev ?? true;
    console.log(
      `\n  Local dev experience is currently: ${current ? chalk.green("enabled") : chalk.red("disabled")}`,
    );
    const answer = await cliPrompts.confirm(
      `  ${current ? "Disable" : "Enable"} it?`,
      !current,
    );
    if (answer !== current) {
      mergeUserConfig({ local_dev: answer });
      console.log(
        chalk.green(`\n  ✓ Local dev ${answer ? "enabled" : "disabled"}.`) +
          chalk.gray(" Restart web server to apply.\n"),
      );
    } else {
      console.log(chalk.gray("\n  No change.\n"));
    }
  }
}
