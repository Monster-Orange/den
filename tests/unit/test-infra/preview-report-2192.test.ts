import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "@jest/globals";

const SCRIPT = path.resolve(__dirname, "../../../scripts/preview-report.mjs");
const call = (fn: string, ...args: unknown[]) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const m = await import(${JSON.stringify(SCRIPT)}); process.stdout.write(JSON.stringify(m.${fn}(...${JSON.stringify(args)})));`,
      ],
      { timeout: 90_000, killSignal: "SIGKILL", encoding: "utf-8" },
    ),
  );
const summarize = (parts: unknown[], root: string) =>
  call("summarize", parts, root);
const resultOf = (s: unknown) => call("resultOf", s);
const describeOf = (r: unknown, label: string): string =>
  call("describe", r, label);
const summaryMarkdown = (r: unknown, label: string): string =>
  call("summaryMarkdown", r, label);
const cli = (...args: string[]) =>
  JSON.parse(
    execFileSync(process.execPath, [SCRIPT, ...args], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf-8",
    }),
  );

const ROOT = "/home/runner/work/den/den";
const file = (name: string, status: string, failed: string[] = []) => ({
  name: `${ROOT}/${name}`,
  status,
  assertionResults: [
    ...failed.map((t) => ({ fullName: t, status: "failed" })),
    { fullName: "ok", status: "passed" },
  ],
});

describe("preview-report: the preview's result line (issue 2192)", () => {
  it("all parts green → green, with the file count", () => {
    const s = summarize(
      [
        {
          part: "1",
          json: { testResults: [file("tests/unit/a.test.ts", "passed")] },
        },
        {
          part: "2",
          json: { testResults: [file("tests/unit/b.test.ts", "passed")] },
        },
      ],
      ROOT,
    );
    expect(resultOf(s)).toEqual({
      state: "success",
      kind: "green",
      files: 2,
      gaps: [],
    });
  });

  it("each failing file is one gap, listed with its failing tests", () => {
    const s = summarize(
      [
        {
          part: "1",
          json: {
            testResults: [
              file("tests/unit/a.test.ts", "failed", ["a › one", "a › two"]),
              file("tests/unit/b.test.ts", "passed"),
              file("tests/unit/c.test.ts", "failed", ["c › three"]),
            ],
          },
        },
      ],
      ROOT,
    );
    expect(s.gaps).toBe(2);
    expect(s.red).toEqual([
      { file: "tests/unit/a.test.ts", tests: ["a › one", "a › two"] },
      { file: "tests/unit/c.test.ts", tests: ["c › three"] },
    ]);
    expect(resultOf(s)).toEqual({
      state: "failure",
      kind: "gaps",
      files: 3,
      gaps: [
        { file: "tests/unit/a.test.ts", tests: ["a › one", "a › two"] },
        { file: "tests/unit/c.test.ts", tests: ["c › three"] },
      ],
    });
  });

  it("a file that failed to load counts, with its error", () => {
    const s = summarize(
      [
        {
          part: "1",
          json: {
            testResults: [
              {
                name: `${ROOT}/tests/unit/d.test.ts`,
                status: "failed",
                assertionResults: [],
                message: "Cannot find module './gone'\n  at x",
              },
            ],
          },
        },
      ],
      ROOT,
    );
    expect(s.red).toEqual([
      { file: "tests/unit/d.test.ts", tests: ["Cannot find module './gone'"] },
    ]);
  });

  it("a part that left no result is a gap, never a silent green", () => {
    const s = summarize(
      [
        {
          part: "1",
          json: { testResults: [file("tests/unit/a.test.ts", "passed")] },
        },
        { part: "2", json: null },
      ],
      ROOT,
    );
    expect(s.gaps).toBe(1);
    expect(s.missing).toEqual(["2"]);
    expect(resultOf(s)).toEqual({
      state: "failure",
      kind: "gaps",
      files: 1,
      gaps: [{ part: "2" }],
    });
  });

  it("no parts and no files is a failure, not green", () => {
    const s = summarize([], ROOT);
    expect(resultOf(s)).toEqual({
      state: "failure",
      kind: "empty",
      files: 0,
      gaps: [],
    });
  });

  it("the description stays within GitHub's 140 characters", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      file(`tests/unit/some-long-name-${i}.browser.test.ts`, "failed", ["x"]),
    );
    const r = resultOf(
      summarize([{ part: "1", json: { testResults: many } }], ROOT),
    );
    expect(r.gaps).toHaveLength(30);
    expect(describeOf(r, "full suite").length).toBeLessThanOrEqual(140);
  });

  it("the summary lists every red file and its failing tests", () => {
    const failed = ["a › one"];
    const md = summaryMarkdown(
      resultOf(
        summarize(
          [
            {
              part: "1",
              json: {
                testResults: [file("tests/unit/a.test.ts", "failed", failed)],
              },
            },
          ],
          ROOT,
        ),
      ),
      "affected",
    );
    expect(md).toContain("tests/unit/a.test.ts");
    expect(md).toContain(failed[0]);
  });

  it("--none: a success of its own kind, with no gaps and nothing run", () => {
    expect(
      cli(
        "--dir",
        "/nonexistent",
        "--parts",
        "0",
        "--label",
        "affected",
        "--context",
        "x",
        "--none",
        "yes",
      ),
    ).toMatchObject({ state: "success", kind: "none", files: 0, gaps: [] });
  });

  it("--pending: the set is pending", () => {
    expect(
      cli(
        "--dir",
        "/nonexistent",
        "--parts",
        "0",
        "--label",
        "full suite",
        "--context",
        "x",
        "--pending",
        "yes",
      ),
    ).toMatchObject({ state: "pending", kind: "running" });
  });

  it("a run reads its parts and reports their result as data", () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "preview-run-"));
    fs.writeFileSync(
      path.join(d, "part-1.json"),
      JSON.stringify({
        testResults: [file("tests/unit/a.test.ts", "failed", ["a › one"])],
      }),
    );
    const out = cli(
      "--dir",
      d,
      "--parts",
      "2",
      "--label",
      "affected",
      "--context",
      "x",
      "--root",
      ROOT,
    );
    fs.rmSync(d, { recursive: true, force: true });
    expect(out).toMatchObject({
      state: "failure",
      kind: "gaps",
      files: 1,
      gaps: [
        { file: "tests/unit/a.test.ts", tests: ["a › one"] },
        { part: "2" },
      ],
    });
  });

  describe("--merge: one part's file from its main run and its docker run", () => {
    const merge = (rest: unknown, docker: unknown) => {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), "preview-merge-"));
      const at = (n: string, v: unknown) => {
        if (v === undefined) return path.join(d, `${n}-absent.json`);
        const f = path.join(d, `${n}.json`);
        fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v));
        return f;
      };
      const out = path.join(d, "out", "part-3.json");
      execFileSync(
        process.execPath,
        [
          SCRIPT,
          "--merge",
          "yes",
          "--rest",
          at("rest", rest),
          "--docker",
          at("docker", docker),
          "--out",
          out,
        ],
        { timeout: 90_000, killSignal: "SIGKILL" },
      );
      const made = fs.existsSync(out)
        ? JSON.parse(fs.readFileSync(out, "utf-8"))
        : null;
      fs.rmSync(d, { recursive: true, force: true });
      return made;
    };
    const one = (name: string) => ({
      testResults: [
        { name: `${ROOT}/${name}`, status: "passed", assertionResults: [] },
      ],
    });

    it("both runs: the part holds both", () => {
      expect(
        merge(
          one("tests/unit/a.test.ts"),
          one("tests/unit/d.test.ts"),
        ).testResults.map((r: { name: string }) => path.basename(r.name)),
      ).toEqual(["a.test.ts", "d.test.ts"]);
    });

    it("an empty docker run: the part holds the main run", () => {
      expect(
        merge(one("tests/unit/a.test.ts"), { testResults: [] }).testResults,
      ).toHaveLength(1);
    });

    it("a docker run that left no result is no part: it reads as a gap", () => {
      expect(merge(one("tests/unit/a.test.ts"), undefined)).toBeNull();
    });

    it("a docker run that left broken JSON is no part either", () => {
      expect(merge(one("tests/unit/a.test.ts"), "{")).toBeNull();
    });

    it("docker results alone are no part: it reads as a gap", () => {
      const made = merge(undefined, one("tests/unit/d.test.ts"));
      expect(made).toBeNull();
      expect(
        resultOf(summarize([{ part: "3", json: made }], ROOT)).gaps,
      ).toEqual([{ part: "3" }]);
    });

    it("a main run that left broken JSON is no part either", () => {
      expect(
        merge('{"testResults": [', one("tests/unit/d.test.ts")),
      ).toBeNull();
    });
  });
});
