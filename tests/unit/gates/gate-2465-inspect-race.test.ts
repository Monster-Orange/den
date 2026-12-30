import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const bin = fs.mkdtempSync(path.join(os.tmpdir(), "den-2465-docker-"));
fs.writeFileSync(
  path.join(bin, "docker"),
  `#!/usr/bin/env node
const [verb, ...args] = process.argv.slice(2);
if (verb === "ps") {
  process.stdout.write("aaa\\nbbb\\n");
  process.exit(0);
}
const gone = (process.env.FAKE_GONE || "").split(",");
const found = args.filter((id) => !gone.includes(id));
if (process.env.FAKE_FAIL) {
  process.stderr.write(process.env.FAKE_FAIL + "\\n");
  process.exit(1);
}
process.stdout.write(
  JSON.stringify(
    found.map((id) => ({
      Id: id,
      State: { Running: true, StartedAt: "t-" + id },
      Config: {
        Labels: {
          "com.docker.compose.service": id === "aaa" ? "worker" : "cache",
        },
      },
    })),
  ),
);
const missing = args.filter((id) => gone.includes(id));
for (const id of missing)
  process.stderr.write("Error: No such object: " + id + "\\n");
process.exit(missing.length ? 1 : 0);
`,
  { mode: 0o755 },
);

afterAll(() => fs.rmSync(bin, { recursive: true, force: true }));

function shop(env: Record<string, string>) {
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `const g = await import("./gate/2465.mjs");
       process.stdout.write(JSON.stringify(g.shop()));`,
    ],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: process.cwd(),
      encoding: "utf-8",
      env: {
        ...process.env,
        ...env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      },
    },
  );
  return { status: r.status, out: r.stdout, err: r.stderr };
}

const running = (id: string) => ({
  id,
  running: true,
  startedAt: `t-${id}`,
});

describe("issue 2465: the gate reads the shop's containers", () => {
  it("lists every container that is still there", () => {
    const r = shop({});
    expect(JSON.parse(r.out)).toEqual({
      worker: running("aaa"),
      cache: running("bbb"),
    });
  });

  it("a container removed between the listing and inspect is gone, not an error", () => {
    const r = shop({ FAKE_GONE: "bbb" });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.out)).toEqual({ worker: running("aaa") });
  });

  it.each([
    "Cannot connect to the Docker daemon at unix:///var/run/docker.sock",
    "permission denied while trying to connect to the Docker daemon socket",
    "Error: No such object: zzz",
  ])("still fails on another docker error: %s", (said) => {
    const r = shop({ FAKE_FAIL: said });
    expect(r.status).not.toBe(0);
    expect(r.err).toContain(said);
  });
});
