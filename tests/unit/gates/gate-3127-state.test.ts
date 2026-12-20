import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "den-3127-state-"));
fs.mkdirSync(path.join(root, "edge", "dynamic"), { recursive: true });
fs.writeFileSync(
  path.join(root, "docker"),
  `#!/usr/bin/env node
const args = process.argv.slice(2);
const old = args.some((a) => a.endsWith("=gate3127-shop-gate3127-old"));
const say = (list) => process.stdout.write(list.join("\\n") + "\\n");
if (args[0] === "ps") say(old ? ["web1", "db1"] : []);
else if (args[0] === "inspect")
  say([
    "web1 " + (process.env.FAKE_WEB || "running t1"),
    "db1 running t0",
  ]);
else if (args[0] === "network")
  say(old ? ["net1"] : (process.env.FAKE_NETWORK || "").split(",").filter(Boolean));
else if (args[0] === "volume")
  say(old ? ["vol1"] : (process.env.FAKE_VOLUME || "").split(",").filter(Boolean));
else process.exit(1);
`,
  { mode: 0o755 },
);

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function node(js: string, env: Record<string, string> = {}): string {
  const r = spawnSync("node", ["--input-type=module", "-e", js], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: process.cwd(),
    encoding: "utf-8",
    env: {
      ...process.env,
      ...env,
      PATH: `${root}${path.delimiter}${process.env.PATH}`,
    },
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
}

const snapshot = (env: Record<string, string> = {}) =>
  node(
    `const g = await import("./gate/3127.mjs");
     process.stdout.write(JSON.stringify(g.snapshot(${JSON.stringify(path.join(root, "edge"))})));`,
    env,
  );

describe("gate 3127's changes-nothing row (issue 3127)", () => {
  it("reads the same snapshot when nothing changed", () => {
    expect(snapshot()).toBe(snapshot());
  });

  it.each([
    ["a stopped web container", { FAKE_WEB: "exited t1" }],
    ["a restarted web container", { FAKE_WEB: "running t2" }],
    ["a new network", { FAKE_NETWORK: "net2" }],
    ["a new volume", { FAKE_VOLUME: "vol2" }],
  ])("sees %s", (_name, env) => {
    expect(snapshot(env)).not.toBe(snapshot());
  });

  it.each([
    ["asked, with nothing changed", { asked: true, waited: true }, true],
    ["did not ask", { asked: false, waited: true }, false],
    ["asked but had changed something", { asked: true, waited: false }, false],
  ])("passes the takeover row only when Den %s", (_, how, ok) => {
    const rows = "1|alpha\n2|beta\n3|gamma";
    const result = {
      before: rows,
      taken: { code: 0, old: [], rows, ...how },
    };
    const out = node(
      `const g = await import("./gate/3127.mjs");
       process.stdout.write(JSON.stringify(g.expect(${JSON.stringify(result)})[1]));`,
    );
    expect(JSON.parse(out).ok).toBe(ok);
  });

  it("closes the second Den when setup fails", () => {
    const out = node(
      `const g = await import("./gate/3127.mjs");
       let closed = 0;
       const den = {
         o: { bed: ${JSON.stringify(path.join(root, "bed"))}, productName: "den" },
         cli: () => { throw new Error("repo_add"); },
         close: async () => { closed += 1; },
       };
       (await import("fs")).mkdirSync(den.o.bed + "/bin", { recursive: true });
       (await import("fs")).mkdirSync(den.o.bed + "/config", { recursive: true });
       (await import("fs")).writeFileSync(den.o.bed + "/bin/den-gate", "");
       const threw = await g.setup({ den2: async () => den }).then(() => false, () => true);
       process.stdout.write(JSON.stringify({ threw, closed }));`,
    );
    expect(JSON.parse(out)).toEqual({ threw: true, closed: 1 });
  });
});
