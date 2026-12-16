import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { cameWithDenDir } from "../../../src/shared/agents/came-with-den.js";
import { localPersonasDir } from "../../../src/shared/agents/persona-store.js";
import { loadPersonas } from "../../../src/shared/agents/personas.js";

const ROOT = path.resolve(__dirname, "../../..");
const made: string[] = [];

afterEach(() => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true });
});

const newState = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "gate-den2-persona-"));
  made.push(d);
  return d;
};

const listed = (state: string) => [
  ...loadPersonas(
    [],
    cameWithDenDir(state),
    {},
    localPersonasDir(state),
  ).keys(),
];

const addTester = (den2: unknown) =>
  spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { addTester } = await import("./gate/lib/test-persona.mjs"); addTester(${JSON.stringify(den2)});`,
    ],
    { cwd: ROOT, encoding: "utf-8", timeout: 30_000 },
  ).status;

describe("a live check's throwaway Den gets its own persona (Refs #2153)", () => {
  it("a new install lists none; after addTester, Den lists tester", () => {
    const state = newState();
    expect(listed(state)).toEqual([]);
    expect(addTester({ o: { denHome: state } })).toBe(0);
    expect(listed(state)).toEqual(["tester"]);
  });

  it("a Den that names no state folder is an error, not a silent pass", () => {
    expect(addTester({ o: {} })).not.toBe(0);
  });

  it.each(["1407", "1668"])(
    "gate %s: tester is there when its setup starts an agent",
    (n) => {
      const state = newState();
      const js = `
        const fs = await import("fs");
        const path = await import("path");
        const home = ${JSON.stringify(state)};
        const seen = [];
        const agent = () => ({
          start: (p) => {
            seen.push(fs.existsSync(path.join(home, "personas", p + ".md")));
            return { code: 0 };
          },
          running: async () => null,
          stop: () => {},
        });
        const d2 = {
          o: { denHome: home },
          cli: () => ({ code: 0, all: "" }),
          agent,
          transcriptPath: () => null,
        };
        const g = await import("./gate/${n}.mjs");
        await g.setup({ den2: async () => d2, sleep: async () => {} });
        console.log(JSON.stringify(seen));`;
      const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
        cwd: ROOT,
        encoding: "utf-8",
        timeout: 30_000,
      });
      const seen = JSON.parse(r.stdout.trim().split("\n").pop()!) as boolean[];
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(Boolean)).toBe(true);
    },
  );
});
