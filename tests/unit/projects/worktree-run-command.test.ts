import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { product } from "../../../src/shared/product.js";
import { commandIn } from "../../../src/projects/worktree-run/command.js";

let root: string;

const folder = (name: string, up: string): string => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(
    path.join(dir, product().manifestYml),
    `services:\n  web:\n    commands:\n      local:\n        up: ${up}\n`,
  );
  return dir;
};

const code = (dir: string) => {
  const r = commandIn(dir, "web");
  return r.ok ? r.command : r.code;
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "wt-cmd-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("issue 3420: the command a worktree run shows and runs", () => {
  it("is the worktree's own up command", () => {
    expect(code(folder("a", "./run-feature.sh"))).toBe("./run-feature.sh");
  });

  it("is refused with a control or text-direction character", () => {
    expect(code(folder("b", '"make up\\nrm x"'))).toBe("bad-characters");
    expect(code(folder("c", '"make \\u202Eup"'))).toBe("bad-characters");
    expect(code(folder("d", '"make \\u001bup"'))).toBe("bad-characters");
  });

  it("is refused when there is none, or it needs a terminal", () => {
    expect(commandIn(root, "web")).toEqual({ ok: false, code: "no-command" });
    expect(code(folder("e", "{ cmd: top, interactive: true }"))).toBe(
      "interactive",
    );
  });
});
