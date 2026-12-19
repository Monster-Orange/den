import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { stableNode, versionedNode } from "../../../src/shared/stable-node.js";
import { scriptEntrypoint } from "../../../src/shared/engine.js";
import {
  denCliCommand,
  resolveServerEntrypoint,
} from "../../../src/edge/web-command.js";
import { hookCommands } from "../../../src/shared/agents/guardrails.js";
import { machineLayout } from "../../../src/ui/cli/os-user-command.js";

let root: string;
let cellar: string;
let opt: string;
const realExec = process.execPath;
const realUseDist = process.env.DEN_USE_DIST;

function brew(prefix: string, formula = "node", version = "26.12.0") {
  const real = path.join(prefix, "Cellar", formula, version, "bin", "node");
  const link = path.join(prefix, "opt", formula, "bin", "node");
  fs.mkdirSync(path.dirname(real), { recursive: true });
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.writeFileSync(real, "#!/bin/sh\n", { mode: 0o755 });
  fs.symlinkSync(real, link);
  return { real, link };
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2984-")));
  ({ real: cellar, link: opt } = brew(path.join(root, "homebrew")));
});
afterEach(() => {
  Object.defineProperty(process, "execPath", { value: realExec });
  if (realUseDist === undefined) delete process.env.DEN_USE_DIST;
  else process.env.DEN_USE_DIST = realUseDist;
  fs.rmSync(root, { recursive: true, force: true });
});

const asExec = (p: string) =>
  Object.defineProperty(process, "execPath", { value: p });

describe("a Homebrew node path without its version in it (issue 2984)", () => {
  it("maps Cellar/node/<version> to opt/node when that link exists", () => {
    expect(stableNode(cellar)).toBe(opt);
    expect(stableNode(cellar)).not.toContain("Cellar");
  });

  it("keeps a versioned formula such as node@22 on its own opt link", () => {
    const v = brew(path.join(root, "homebrew"), "node@22", "22.11.0");
    expect(stableNode(v.real)).toBe(v.link);
  });

  it("keeps the path when the opt link is missing, and any other path as it is", () => {
    fs.rmSync(opt);
    expect(stableNode(cellar)).toBe(cellar);
    expect(stableNode("/usr/local/bin/node")).toBe("/usr/local/bin/node");
  });

  it("says which paths name a node version", () => {
    expect(versionedNode(cellar)).toBe(true);
    expect(versionedNode(opt)).toBe(false);
    expect(
      versionedNode("/Users/x/.nvm/versions/node/v24.13.0/bin/node"),
    ).toBe(true);
    expect(versionedNode("/usr/local/bin/node")).toBe(false);
  });
});

describe("every launch path Den writes uses it", () => {
  it("the engine's entrypoints (session host, CLI)", () => {
    asExec(cellar);
    process.env.DEN_USE_DIST = "1";
    const engine = path.join(root, "engine");
    fs.mkdirSync(path.join(engine, "dist/src/ui/cli"), { recursive: true });
    fs.writeFileSync(path.join(engine, "dist/src/ui/cli/index.js"), "");
    expect(scriptEntrypoint("src/ui/cli/index.ts", engine).command).toBe(opt);
  });

  it("the server and CLI commands the web job and restarts start", () => {
    asExec(cellar);
    process.env.DEN_USE_DIST = "1";
    const engine = path.join(root, "engine2");
    for (const f of ["dist/src/ui/server/index.js", "dist/src/ui/cli/index.js"]) {
      fs.mkdirSync(path.dirname(path.join(engine, f)), { recursive: true });
      fs.writeFileSync(path.join(engine, f), "");
    }
    expect(resolveServerEntrypoint(engine).cmd).toBe(opt);
    process.env.DEN_ROOT = engine;
    try {
      expect(denCliCommand().cmd).toBe(opt);
    } finally {
      delete process.env.DEN_ROOT;
    }
  });

  it("the agents' hook commands", () => {
    asExec(cellar);
    const text = JSON.stringify(hookCommands());
    expect(text).toContain(opt);
    expect(text).not.toContain("Cellar");
  });

  it("the login layout's runtime", () => {
    asExec(cellar);
    expect(machineLayout("darwin").runtime.bin).toBe(opt);
  });
});
