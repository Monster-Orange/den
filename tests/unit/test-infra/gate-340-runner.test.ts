import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

describe("gate 340", () => {
  it("lists agents in the project the bed runs in", () => {
    const js = `
      const { run } = await import("./gate/340.mjs");
      const calls = [];
      await run({ cli: (args) => { calls.push(args);
        return { code: 0, out: args[0] === "doctor" ? '{"checks":[{"id":"node","status":"ok"}]}' : "[]" }; } });
      console.log(JSON.stringify(calls));
    `;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: path.resolve(__dirname, "../../.."),
      env: { ...process.env, BG_WS: "proj-bed" },
      encoding: "utf8",
      timeout: 60_000,
    });
    const calls: string[][] = JSON.parse(r.stdout);
    const list = calls.find((a) => a[0] === "agents" && a[1] === "list")!;
    expect(list).toContain("-w");
    expect(list[list.indexOf("-w") + 1]).toBe("proj-bed");
  });
});
