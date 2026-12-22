import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");
const made: string[] = [];

afterEach(() => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true });
});

describe("the Den-to-Den ask's live check (Refs #2978)", () => {
  it("calls the tool as the agent, in its project, and reads the answer", () => {
    const bed = fs.mkdtempSync(path.join(os.tmpdir(), "gate 2978-"));
    made.push(bed);
    fs.mkdirSync(path.join(bed, "bin"));
    fs.writeFileSync(
      path.join(bed, "bin", "den-gate"),
      `#!${process.execPath}\nconsole.log(JSON.stringify(process.argv.slice(2)));\n`,
      { mode: 0o755 },
    );
    const args = { project: "proj-gate", text: "it's a 'quoted' ask" };
    const js = `
      const { spawnSync } = await import("child_process");
      const g = await import("./gate/2978.mjs");
      const den = {
        o: { bed: ${JSON.stringify(bed)} },
        agent: () => ({
          sh: async (cmd) => {
            const r = spawnSync("/bin/sh", ["-c", cmd], { encoding: "utf-8" });
            return { status: r.status, out: r.stdout, err: r.stderr };
          },
        }),
      };
      console.log(await g.callAs(den, "g2978-asker", "den_ask", ${JSON.stringify(args)}));`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: ROOT,
      encoding: "utf-8",
      timeout: 30_000,
    });
    const argv = JSON.parse(r.stdout.trim()) as string[];
    expect(argv.slice(0, -1)).toEqual([
      "mcp",
      "--workspace",
      "proj-gate",
      "--actor",
      "agent:g2978-asker",
      "--call",
      "den_ask",
    ]);
    expect(JSON.parse(argv.at(-1)!)).toEqual(args);
  });

  const rows = (delivered: boolean) => {
    const js = `
      const g = await import("./gate/2978.mjs");
      const fs = await import("fs");
      const os = await import("os");
      const path = await import("path");
      const home = fs.mkdtempSync(path.join(os.tmpdir(), "gate-2978-"));
      let late = 0;
      const real = Date.now;
      Date.now = () => real() + late;
      const typed = { "g2978-lead": [], "g2978-asker": [] };
      const off = { set: false };
      let n = 0;
      const answer = (cmd) => {
        if (cmd.includes("gate-2978-no-such-project"))
          return "Refused: no_such_project";
        if (cmd.includes("den_ask_reply")) {
          typed["g2978-asker"].push("[den-ask a1] done gate 2978: done, the newer tag runs");
          return "sent";
        }
        const id = "a" + ++n;
        if (off.set)
          typed["g2978-asker"].push("[den-ask " + id + "] refused_by_setting docs/den-ask.md");
        else if (${delivered})
          typed["g2978-lead"].push(
            "[den-ask " + id + "] g2978-asker gate 2978: stop the old run and start the newer tag den_ask_reply",
          );
        return JSON.stringify({ ask_id: id });
      };
      const den = {
        o: { bed: home, denHome: home },
        sleep: async (ms) => { late += ms; },
        cli: () => { off.set = true; return { code: 0 }; },
        agent: (id) => ({
          start: () => {},
          running: async () => ({}),
          sh: async (cmd) => ({ status: 0, out: answer(cmd), err: "" }),
          typed: async ({ since }) =>
            typed[id].splice(0).map((text) => ({ text, since })),
        }),
      };
      const result = await g.run(den, { d2: den });
      fs.rmSync(home, { recursive: true });
      console.log(JSON.stringify(g.expect([{ result }]).map((r) => r.ok)));`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: ROOT,
      encoding: "utf-8",
      timeout: 30_000,
    });
    return JSON.parse(r.stdout.trim()) as boolean[];
  };

  it("passes every clause when the ask reaches the lead and is answered", () => {
    expect(rows(true)).toEqual([true, true, true, true]);
  });

  it("fails when Den takes the ask but never delivers it", () => {
    expect(rows(false)).toEqual([false, false, false, false]);
  });
});
