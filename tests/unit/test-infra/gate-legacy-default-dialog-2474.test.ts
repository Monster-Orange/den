import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

const SCRIPT = `
const { dismissLegacyDefault } = await import("./gate/lib/dismiss-legacy-default.mjs");
const open = process.argv[1] === "open";
const calls = [];
const locator = (sel) => ({
  locator: (inner) => locator(sel + " " + inner),
  waitFor: async (o) => {
    calls.push("wait:" + sel + ":" + o.state);
    if (!open && o.state === "visible") throw new Error("timeout");
  },
  click: async () => { calls.push("click:" + sel); },
});
const result = await dismissLegacyDefault({ locator }, { waitMs: 10 });
console.log(JSON.stringify({ result, calls }));
`;

const run = (mode: "open" | "none") => {
  const r = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", SCRIPT, mode],
    { cwd: ROOT, encoding: "utf-8", timeout: 30_000 },
  );
  return JSON.parse(r.stdout) as { result: boolean; calls: string[] };
};

describe("a live check closes the old-default question with Keep (Refs #2474)", () => {
  it("an open #ld-dlg is answered with its cancel (Keep) button", () => {
    const { result, calls } = run("open");
    expect(result).toBe(true);
    expect(calls).toContain('click:dialog#ld-dlg[open] button[value="cancel"]');
    expect(calls).toContain("wait:#ld-dlg:detached");
  });

  it("with no dialog it returns false and clicks nothing", () => {
    const { result, calls } = run("none");
    expect(result).toBe(false);
    expect(calls.some((c) => c.startsWith("click:"))).toBe(false);
  });

  it.each(["415", "746"])(
    "gate/%s.mjs imports the helper and calls it after opening the page",
    (n) => {
      const src = fs.readFileSync(path.join(ROOT, `gate/${n}.mjs`), "utf-8");
      expect(src).toContain('from "./lib/dismiss-legacy-default.mjs"');
      expect(src.match(/dismissLegacyDefault\(/g)?.length ?? 0).toBeGreaterThan(
        0,
      );
    },
  );
});
