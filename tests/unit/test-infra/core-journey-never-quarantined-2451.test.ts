import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { tempDirs } from "../../temp-dirs";

const ROOT = path.join(__dirname, "../../..");
const tmp = tempDirs();

type Entry = {
  file: string;
  test: string;
  issue: number;
  added: string;
  guards: string;
  items?: number[];
};
const today = new Date().toISOString().slice(0, 10);
const entry = (e: Partial<Entry>): Entry => ({
  file: "tests/fixtures/quarantine/flaky.fixture.ts",
  test: "quarantine fixture the flaky one",
  issue: 1992,
  added: today,
  guards: "none",
  ...e,
});

const NAMING: [string, Entry][] = [
  ["its issue", entry({ issue: 2451 })],
  ["its items", entry({ items: [2451] })],
  ["its module", entry({ file: "gate/2451.mjs" })],
  ["a test file for it", entry({ file: "tests/unit/x/journey-2451.test.ts" })],
];

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const q = require("../../quarantine.cjs") as {
  neverQuarantined(e: Entry): boolean;
  quarantineProblems(doc: { entries: Entry[] }): string[];
};

function blockingCodes(entries: Entry[]): string[] {
  const dir = tmp("den-core-journey-");
  const list = path.join(dir, "quarantine.json");
  const output = path.join(dir, "output");
  fs.writeFileSync(list, JSON.stringify({ entries }));
  fs.writeFileSync(output, "");
  execFileSync(process.execPath, ["scripts/release-quarantine.mjs"], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: ROOT,
    env: {
      ...process.env,
      DEN_TEST_QUARANTINE_FILE: list,
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: "",
      GITHUB_REF_NAME: "",
      GITHUB_API_URL: "http://127.0.0.1:9",
    },
  });
  const line = /^blocking=(.*)$/m.exec(fs.readFileSync(output, "utf-8"));
  return (JSON.parse(line![1]) as { code: string }[]).map((e) => e.code);
}

describe("the core-journey check is never quarantined or waived", () => {
  it.each(NAMING)("an entry naming it by %s is a core journey", (_how, e) => {
    expect(q.neverQuarantined(e)).toBe(true);
  });

  it("another entry is not", () => {
    expect(q.neverQuarantined(entry({}))).toBe(false);
  });

  it.each(NAMING)("the entry list refuses one naming it by %s", (_how, e) => {
    expect(
      q
        .quarantineProblems({ entries: [e] })
        .filter((p) => /core-journey/.test(p)),
    ).toHaveLength(1);
  });

  it("the release quarantine keeps it blocking, with its own code", () => {
    expect(blockingCodes(NAMING.map(([, e]) => e))).toEqual(
      NAMING.map(() => "core-journey"),
    );
  });
});
