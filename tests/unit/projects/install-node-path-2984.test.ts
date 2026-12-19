import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ENGINE = path.resolve(__dirname, "../../..");
const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function rig() {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-2984i-")),
  );
  tmps.push(root);
  const dist = path.join(root, "dist");
  fs.mkdirSync(dist);
  fs.writeFileSync(path.join(dist, "den.yml"), "");
  const real = path.join(root, "homebrew/Cellar/node/26.12.0/bin/node");
  const link = path.join(root, "homebrew/opt/node/bin/node");
  fs.mkdirSync(path.dirname(real), { recursive: true });
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.writeFileSync(real, "#!/bin/sh\necho 26\n", { mode: 0o755 });
  fs.symlinkSync(real, link);
  return { root, dist, real, link };
}

function print(
  r: ReturnType<typeof rig>,
  kind: "print" | "print-host",
  env: Record<string, string>,
) {
  const out = spawnSync(
    "bash",
    [path.join(ENGINE, "service/install.sh"), kind],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf8",
      env: {
        PATH: `${path.dirname(r.real)}:/usr/bin:/bin`,
        HOME: r.root,
        DEN_ROOT: r.dist,
        DEN_SERVICE_MODE: "login",
        ...env,
      },
    },
  );
  return { status: out.status, text: out.stdout, err: out.stderr };
}

describe("the login items' node path has no Node version in it (issue 2984)", () => {
  it("the web job runs Homebrew's opt/node, not the Cellar path found on PATH", () => {
    const r = rig();
    const o = print(r, "print", {});
    expect(o.status).toBe(0);
    expect(o.text).toContain(`<string>${r.link}</string>`);
    expect(o.text).not.toContain("Cellar");
  });

  it("the host job too, and a node named by DEN_SERVICE_NODE is mapped the same way", () => {
    const r = rig();
    const o = print(r, "print-host", { DEN_SERVICE_NODE: r.real });
    expect(o.status).toBe(0);
    expect(o.text).toContain(`<string>${r.link}</string>`);
    expect(o.text).not.toContain("Cellar");
  });

  it("a node with no opt link is left as it is", () => {
    const r = rig();
    fs.rmSync(r.link);
    const o = print(r, "print", {});
    expect(o.status).toBe(0);
    expect(o.text).toContain(`<string>${r.real}</string>`);
  });
});
