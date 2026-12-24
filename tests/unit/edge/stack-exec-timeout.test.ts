import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execInService } from "../../../src/projects/stacks/exec.js";
import type { StackContext } from "../../../src/projects/stacks/runtime.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";

let tmp: string;
const before = process.env.PATH;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-exec-timeout-"));
  fs.mkdirSync(path.join(tmp, "repo"));
  fs.writeFileSync(
    path.join(tmp, "docker"),
    `#!/bin/sh\nsleep 20 &\necho $! > "${tmp}/child"\nwait\n`,
    { mode: 0o755 },
  );
  process.env.PATH = `${tmp}:${before}`;
});

afterAll(() => {
  process.env.PATH = before;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("the timeout ends the request (issue 2178)", () => {
  it("answers on time though docker's child holds the pipes, and stops that child", async () => {
    const s = {
      name: "shop",
      repo: "shop",
      repoPath: path.join(tmp, "repo"),
      files: ["docker-compose.yml"],
      routes: {},
      generate: [],
      uses: [],
      env: {},
      profiles: [],
    } as StackConfig;
    const ctx = {
      edge: { org: "acme", domain: "acme.localhost", stateDir: tmp },
      stacks: { shop: s },
      workspace: "main",
    } as unknown as StackContext;
    const started = Date.now();
    const r = await execInService(ctx, s, "web", ["true"], 1);
    expect(r.timedOut).toBe(true);
    expect(r.exitCode).toBe(124);
    expect(Date.now() - started).toBeLessThan(8000);
    const child = Number(fs.readFileSync(path.join(tmp, "child"), "utf-8"));
    await new Promise((res) => setTimeout(res, 300));
    expect(alive(child)).toBe(false);
  }, 40000);
});
