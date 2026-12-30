import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.join(__dirname, "../../..");
let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-alert-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const calls = () => {
  const f = path.join(dir, "calls");
  return fs.existsSync(f)
    ? fs
        .readFileSync(f, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];
};

function fakeDen() {
  const bin = path.join(dir, "den");
  fs.writeFileSync(
    bin,
    `#!${process.execPath}\nrequire("fs").appendFileSync(${JSON.stringify(path.join(dir, "calls"))}, JSON.stringify(process.argv.slice(2)) + "\\n");\n`,
    { mode: 0o755 },
  );
  return bin;
}

const alert = (env: Record<string, string>, a: unknown) =>
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { raise } = await import("./scripts/train-alert.mjs");
       raise(${JSON.stringify(a)}, { ...process.env, ...${JSON.stringify(env)} });`,
    ],
    { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf8" },
  );

const flag = (args: string[], name: string) =>
  args.filter((_, i) => args[i - 1] === name);

describe("the train's alert", () => {
  it("posts to the bell when no alert command is set", () => {
    alert(
      { DEN_TRAIN_ALERT_CMD: "", DEN_TRAIN_DEN_BIN: fakeDen() },
      { step: "gates", code: "gate-failed" },
    );
    const [a] = calls();
    expect(a.slice(0, 2)).toEqual(["notifications", "post"]);
    expect(flag(a, "--kind")).toEqual(["decision"]);
    expect(flag(a, "--title")).toEqual(["bell.m.trainStopped"]);
    expect(flag(a, "--field")).toEqual(["step=gates", "code=gate-failed"]);
    expect(flag(a, "--dedupe")[0]).toMatch(
      /^train:\d{4}-\d{2}-\d{2}:gates:gate-failed$/,
    );
  });

  it("posts an expiring entry by its file and date", () => {
    alert(
      { DEN_TRAIN_ALERT_CMD: "", DEN_TRAIN_DEN_BIN: fakeDen() },
      {
        step: "quarantine-warning",
        code: "quarantine-expiring",
        entry: { file: "tests/a.test.ts", expires: "2026-12-13" },
      },
    );
    const [a] = calls();
    expect(flag(a, "--title")).toEqual(["bell.m.quarantineExpiring"]);
    expect(flag(a, "--field")).toEqual([
      "file=tests/a.test.ts",
      "expires=2026-12-13",
    ]);
  });

  it("runs the set command instead of posting", () => {
    const mark = path.join(dir, "mark");
    alert(
      {
        DEN_TRAIN_ALERT_CMD: `echo "$TRAIN_STEP $TRAIN_CODE" > ${mark}`,
        DEN_TRAIN_DEN_BIN: fakeDen(),
      },
      { step: "gates", code: "gate-failed" },
    );
    expect(fs.readFileSync(mark, "utf8").trim()).toBe("gates gate-failed");
    expect(calls()).toEqual([]);
  });

  it("goes on when there is no den to post with", () => {
    expect(() =>
      alert(
        {
          DEN_TRAIN_ALERT_CMD: "",
          DEN_TRAIN_DEN_BIN: path.join(dir, "none"),
        },
        { step: "gates", code: "gate-failed" },
      ),
    ).not.toThrow();
  });
});

describe("the train's alert path", () => {
  const load = (body: string) =>
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const m = await import("./scripts/train-alert.mjs"); ${body}`,
      ],
      { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf8" },
    );

  it("a dry run posts nothing", () => {
    load(
      `m.raise({ step: "gates", code: "gate-failed" }, { ...process.env, DEN_TRAIN_ALERT_CMD: "", DEN_TRAIN_DEN_BIN: ${JSON.stringify(fakeDen())} }, { dryRun: true });`,
    );
    expect(calls()).toEqual([]);
  });

  it("is missing when no command is set and den is not on the job's PATH", () => {
    const out = (env: object, p: string) =>
      load(
        `process.stdout.write(m.alertPath(${JSON.stringify(env)}, ${JSON.stringify(p)}));`,
      );
    expect(out({}, dir)).toBe("alert-path-missing");
    expect(out({ DEN_TRAIN_ALERT_CMD: "x" }, dir)).toBe("ok");
    expect(out({ DEN_TRAIN_DEN_BIN: "/x/den" }, dir)).toBe("ok");
    fakeDen();
    expect(out({}, dir)).toBe("ok");
  });
});
