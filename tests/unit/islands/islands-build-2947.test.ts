import { beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");
const OUT = path.join(ROOT, "src/ui/server/public/islands");

const run = (script: string, env: Record<string, string> = {}) =>
  spawnSync("node", [path.join(ROOT, "scripts", script)], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });

describe("2947: the islands build", () => {
  beforeAll(() => {
    const built = run("build-islands.mjs");
    expect(built.status).toBe(0);
  }, 120_000);

  it("writes the shared client and the settings island as ES modules", () => {
    for (const f of ["query.js", "settings.js"])
      expect(fs.existsSync(path.join(OUT, f))).toBe(true);
    expect(fs.readFileSync(path.join(OUT, "query.js"), "utf8")).toContain(
      "denQuery",
    );
  });

  it("the shared client is under its 10 KB gzipped budget, the settings island under 75 KB", () => {
    const ok = run("check-islands-size.mjs");
    expect(ok.status).toBe(0);
    const out = JSON.parse(ok.stdout) as {
      client: number;
      island: number;
    };
    expect(out.client).toBeLessThan(10 * 1024);
    expect(out.island).toBeLessThan(75 * 1024);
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
    expect(island.stderr).toContain("island");
  });
});
