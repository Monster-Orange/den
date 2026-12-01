import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { sourceFiles } from "../helpers/source-dirs.js";

const SRC = path.resolve(__dirname, "../../../src");
const CLI = path.join(SRC, "ui", "cli");
const SERVER = path.join(SRC, "ui", "server");

const inside = (f: string, dir: string) => f.startsWith(dir + path.sep);

const MOVED_CLI = [
  "agents/agent-ops.ts",
  "distribution/create.ts",
  "doctor/doctor-boxes.ts",
  "doctor/doctor-env-hold.ts",
  "doctor/doctor-hub-held.ts",
  "doctor/doctor-hub-previous.ts",
  "doctor/doctor-onboard.ts",
  "doctor/doctor-owner.ts",
  "doctor/doctor-ptys.ts",
  "doctor/doctor-repo-roots.ts",
  "doctor/doctor-route-agents.ts",
  "doctor/doctor-server-log.ts",
  "doctor/doctor-skill-packs.ts",
  "doctor/doctor-throwaway.ts",
  "doctor/doctor-token-refusals.ts",
  "doctor/doctor-vms.ts",
  "doctor/doctor-where.ts",
  "doctor/env-probe.ts",
  "doctor/health-display.ts",
  "edge/server-identity.ts",
  "edge/web-service.ts",
  "gate/cli/gate-test-list.ts",
  "gate/cli/module-selection.ts",
  "gate/cli/results-viewer.ts",
  "gate/cli/test-runner.ts",
  "projects/clone-plan.ts",
  "projects/config-skill-packs.ts",
  "projects/init.ts",
  "projects/invocation-target.ts",
  "projects/named-target.ts",
  "projects/onboard-reads.ts",
  "projects/repo-detect.ts",
  "projects/stalled-setup-recovery.ts",
  "projects/target-workspace.ts",
  "projects/up-args.ts",
  "projects/validate-all.ts",
  "projects/workspace-notes.ts",
  "projects/workspace-person.ts",
  "shared/cli/flag-parser.ts",
  "shared/cli/json-out.ts",
  "shared/cli/notice.ts",
  "shared/cli/prompts.ts",
  "shared/cli/spinner.ts",
  "shared/cli/table.ts",
  "shared/proc-lookup.ts",
];

function cliFiles(): string[] {
  const files = new Set([
    ...sourceFiles(CLI, { match: /\.ts$/, deep: true }),
    ...sourceFiles(SRC, { match: /-(?:command|cli)\.ts$/, deep: true }),
    ...MOVED_CLI.map((f) => path.join(SRC, f)),
  ]);
  return [...files].filter((f) => !inside(f, SERVER)).sort();
}

describe("the CLI imports no server module", () => {
  it("no CLI file, in src/ui/cli or a domain's *-command.ts or *-cli.ts, imports from src/ui/server", () => {
    const hits: string[] = [];
    for (const f of cliFiles()) {
      const src = fs.readFileSync(f, "utf8");
      const re = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
      for (let m = re.exec(src); m; m = re.exec(src)) {
        const target = path.resolve(path.dirname(f), m[1]);
        if (inside(target, SERVER))
          hits.push(`${path.relative(SRC, f)} → ${m[1]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("the walk reaches a domain's CLI files outside src/ui/cli", () => {
    const outside = cliFiles().filter((f) => !inside(f, CLI));
    expect(outside.map((f) => path.relative(SRC, f))).toContain(
      path.join("agents", "deps-cli.ts"),
    );
  });

  it("a shim in src/ui/cli is read at the file it points to", () => {
    const shims = fs
      .readdirSync(CLI)
      .filter((n) => n.endsWith(".ts"))
      .map((n) => path.join(CLI, n))
      .filter((f) =>
        /^export \* from "[^"]+";\s*$/.test(fs.readFileSync(f, "utf8")),
      );
    expect(shims.length).toBeGreaterThan(0);
    const scanned = cliFiles();
    for (const f of shims) expect(scanned).not.toContain(f);
    expect(scanned.map((f) => path.relative(SRC, f))).toContain(
      path.join("startup", "cli-main.ts"),
    );
  });

  it("each CLI file that moved out of src/ui/cli is still there to scan", () => {
    for (const f of MOVED_CLI)
      expect([f, fs.existsSync(path.join(SRC, f))]).toEqual([f, true]);
  });
});
