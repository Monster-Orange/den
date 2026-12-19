import { beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");
const OUT = path.join(ROOT, "src/ui/server/public/islands");

const run = (script: string, env: Record<string, string> = {}) =>
  spawnSync("node", [path.join(ROOT, "scripts", script)], {
    timeout: 300_000,
    killSignal: "SIGKILL",
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });

describe("2947: the islands build", () => {
  beforeAll(() => {
    const built = run("build-islands.mjs");
    expect(built.status).toBe(0);
  }, 120_000);

  it("writes the shared client, the settings island and the Coach island as ES modules", () => {
    for (const f of ["query.js", "settings.js", "coach.js"])
      expect(fs.existsSync(path.join(OUT, f))).toBe(true);
  });

  it("the shared client is under its 10 KB gzipped budget, each island under 75 KB", () => {
    const ok = run("check-islands-size.mjs");
    expect(ok.status).toBe(0);
    const out = JSON.parse(ok.stdout) as {
      client: number;
      settings: number;
      coach: number;
    };
    expect(out.client).toBeLessThan(10 * 1024);
    expect(out.settings).toBeLessThan(75 * 1024);
    expect(out.coach).toBeLessThan(75 * 1024);
  });

  it("the check fails when a budget is exceeded, and names which", () => {
    const client = run("check-islands-size.mjs", {
      DEN_ISLANDS_BUDGET_CLIENT: "1000",
    });
    expect(client.status).not.toBe(0);
    expect(client.stderr).toContain("client");
    const island = run("check-islands-size.mjs", {
      DEN_ISLANDS_BUDGET_ISLAND: "1000",
    });
    expect(island.status).not.toBe(0);
    expect(island.stderr).toContain("the settings is");
    expect(island.stderr).toContain("the coach is");
  });
});
