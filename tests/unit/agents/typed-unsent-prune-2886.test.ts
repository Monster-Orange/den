import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  dropDeadTyped,
  recallTyped,
  unsent,
} from "../../../src/agents/typed-box-cli.js";

const dirs: string[] = [];
afterEach(() => {
  unsent.clear();
  dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
});

const entry = (text: string) => ({
  text,
  at: Date.now() - 3_600_000,
  footer: 0,
});

describe("old entries in typed-unsent.json on upgrade (issue 2886)", () => {
  it("drops the entries of sessions that are no longer live and keeps the live one, typing nothing", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prune2886-"));
    dirs.push(dir);
    const file = path.join(dir, "typed-unsent.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        gone1: entry("Den: this session is done"),
        gone2: entry("Den: this session is done"),
        live1: entry("Den: this session is done"),
      }),
    );
    expect(dropDeadTyped(dir, new Set(["live1"]))).toBe(2);
    expect(Object.keys(JSON.parse(fs.readFileSync(file, "utf-8")))).toEqual([
      "live1",
    ]);
    expect(recallTyped(dir, "gone1")).toBeUndefined();
    expect(recallTyped(dir, "live1")).toBeDefined();
  });

  it("changes nothing and writes nothing when every entry is live or the file is absent", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prune2886-"));
    dirs.push(dir);
    expect(dropDeadTyped(dir, new Set())).toBe(0);
    expect(fs.existsSync(path.join(dir, "typed-unsent.json"))).toBe(false);
  });
});
