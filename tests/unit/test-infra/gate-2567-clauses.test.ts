import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

interface Row {
  clause: string;
  ok: boolean | null;
  skip?: string;
}

function rows(result: unknown): Row[] {
  const js = `
    const g = await import("./gate/2567.mjs");
    console.log(JSON.stringify(g.expect([{ result: ${JSON.stringify(result)} }])));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 30_000,
  });
  if (r.status !== 0) throw new Error(r.stderr || `exit ${r.status}`);
  return JSON.parse(r.stdout.trim().split("\n").pop()!) as Row[];
}

const good = {
  count: 300,
  startCode: 0,
  restartCode: 0,
  backMs: 3000,
  bytes: 200000,
  refused: { read: 300, bash: 300 },
};

describe("gate/2567.mjs: what it writes", () => {
  it("passes all three when the agent comes back small and every install is refused", () => {
    expect(rows(good).map((r) => r.ok)).toEqual([true, true, true]);
  });

  it("an agent that does not come back fails the first clause only", () => {
    expect(rows({ ...good, backMs: null }).map((r) => r.ok)).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("a settings file over the limit fails the second clause", () => {
    expect(rows({ ...good, bytes: 2205956 }).map((r) => r.ok)).toEqual([
      true,
      false,
      true,
    ]);
  });

  it.each([
    { read: 299, bash: 300 },
    { read: 300, bash: 299 },
  ])("a missed install fails the third clause: %o", (refused) => {
    expect(rows({ ...good, refused }).map((r) => r.ok)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("no installs folder of its own: every clause is skipped, never passed", () => {
    expect(rows({ skip: "needs-own-installs-dir" })).toEqual(
      expect.arrayContaining([expect.objectContaining({ ok: null })]),
    );
  });
});
