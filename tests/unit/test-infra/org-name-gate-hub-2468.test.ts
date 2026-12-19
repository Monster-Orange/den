import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { DEFAULT_HUB_URL } from "../../../src/hub-link/hub-url.js";

const GATE = path.resolve("scripts/org-name-gate.mjs");
const HOME = "src/hub-link/hub-url.ts";
const LINE = `export const DEFAULT_HUB_URL = "${DEFAULT_HUB_URL}";`;
const listed = new URL(DEFAULT_HUB_URL).hostname.split(".")[1]!;
const made: string[] = [];
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

function gate(file: string, text: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "org-gate-"));
  made.push(dir);
  fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), `${text}\n`);
  fs.writeFileSync(path.join(dir, "package.json"), "{}\n");
  execFileSync("git", ["init", "-q"], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: dir,
  });
  execFileSync("git", ["add", "-A"], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: dir,
  });
  const r = spawnSync("node", [GATE], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: dir,
    encoding: "utf-8",
    env: { ...process.env, DEN_ORG_NAMES: listed },
  });
  return { code: r.status, hits: r.stdout.match(/^\S+:\d+ /gm) ?? [] };
}

describe("the org-name gate and the built-in Hub address (#2468)", () => {
  it("passes the exact constant line in its own file", () => {
    expect(gate(HOME, LINE).code).toBe(0);
  });

  it("refuses the same line in any other file", () => {
    const r = gate("src/hub-link/other.ts", LINE);
    expect([r.code, r.hits]).toEqual([1, ["src/hub-link/other.ts:1 "]]);
  });

  it("refuses the address on another line of that file", () => {
    for (const other of [
      `// ${DEFAULT_HUB_URL}`,
      `export const OTHER_URL = "${DEFAULT_HUB_URL}";`,
      `${LINE} `,
      LINE.replace('.com"', '.com/x"'),
    ]) {
      const r = gate(HOME, `${LINE}\n${other}`);
      expect([r.code, r.hits]).toEqual([1, [`${HOME}:2 `]]);
    }
  });
});
