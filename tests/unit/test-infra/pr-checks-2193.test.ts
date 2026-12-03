import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.join(__dirname, "../../..");
const AFFECTED = path.join(ROOT, "scripts", "affected-tests.mjs");
const PLAN = path.join(ROOT, "scripts", "shard-plan.cjs");
const MAP_FILE = path.join(ROOT, "tests", "affected-map.json");

const made: string[] = [];
function tmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2193-"));
  made.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

function call<T>(fn: string, ...args: unknown[]): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2193-"));
  const file = path.join(dir, "args.json");
  fs.writeFileSync(file, JSON.stringify(args));
  try {
    const out = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { readFileSync } from "node:fs"; const m = await import(${JSON.stringify(AFFECTED)}); const r = m[${JSON.stringify(fn)}](...JSON.parse(readFileSync(process.argv[1], "utf-8"))); process.stdout.write(JSON.stringify(r instanceof Set ? [...r] : r));`,
        file,
      ],
      { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024, timeout: 20_000 },
    );
    return JSON.parse(out) as T;
  } catch (err) {
    const { status, signal } = err as { status?: number; signal?: string };
    throw new Error(`${fn}: status ${status}, signal ${signal}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("issue 2193: a pull request's related tests stop two imports from the change", () => {
  const sources = {
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": 'import { a } from "./a.js";\nexport const b = a;\n',
    "src/c.ts": 'import { b } from "./b.js";\nexport const c = b;\n',
    "packages/den-ui/src/menu.js": "export const menu = 1;\n",
    "tests/direct.test.ts": 'import { a } from "../src/a.js";\n',
    "tests/mocked.test.ts":
      'jest.unstable_mockModule("../src/a.js", () => ({}));\n',
    "tests/two.test.ts": 'import { b } from "../src/b.js";\n',
    "tests/three.test.ts": 'import { c } from "../src/c.js";\n',
    "tests/kit.test.ts": 'import { menu } from "/kit/menu.js";\n',
    "tests/other.test.ts": "export {};\n",
  };
  const tests = Object.keys(sources).filter((f) => f.endsWith(".test.ts"));

  it("picks the tests that import the change, or import a file that does, and no further", () => {
    const got = call<string[]>(
      "relatedTests",
      ["src/a.ts"],
      sources,
      tests,
      2,
    ).sort();
    expect(got).toEqual([
      "tests/direct.test.ts",
      "tests/mocked.test.ts",
      "tests/two.test.ts",
    ]);
  });

  it("follows jest's mapped paths, such as /kit/", () => {
    expect(
      call<string[]>(
        "relatedTests",
        ["packages/den-ui/src/menu.js"],
        sources,
        tests,
        2,
      ),
    ).toEqual(["tests/kit.test.ts"]);
  });

  it("the depth is two", () => {
    expect(call<number>("relatedDepth")).toBe(2);
  });
});

describe("issue 2193: never an empty list", () => {
  function select(map: string) {
    const out = path.join(tmp(), "affected.txt");
    const r = spawnSync(
      process.execPath,
      [AFFECTED, "HEAD", "HEAD", "--out", out, "--map", map],
      { cwd: ROOT, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 },
    );
    const list = fs.existsSync(out) ? fs.readFileSync(out, "utf-8") : "";
    return { status: r.status, stderr: r.stderr, list };
  }

  it("a change that picks no tests runs the smoke set, never all of them", () => {
    const { status, list } = select(MAP_FILE);
    const smoke = (
      JSON.parse(fs.readFileSync(MAP_FILE, "utf-8")) as { smoke: string[] }
    ).smoke;
    expect(status).toBe(0);
    expect(list.split("\n").filter(Boolean).sort()).toEqual([...smoke].sort());
  });

  it("an empty list fails the selection, and writes no list", () => {
    const dir = tmp();
    const map = path.join(dir, "map.json");
    fs.writeFileSync(
      map,
      JSON.stringify({
        ...JSON.parse(fs.readFileSync(MAP_FILE, "utf-8")),
        smoke: [],
      }),
    );
    const { status, stderr, list } = select(map);
    expect(status).toBe(1);
    expect(stderr).toMatch(/empty/);
    expect(list).toBe("");
  });
});

describe("issue 2193: an affected set is planned in short shards", () => {
  function plan(
    files: string[],
    times: Record<string, number>,
    extra: string[],
    env: Record<string, string> = {},
  ) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "files.txt"), files.join("\n") + "\n");
    fs.writeFileSync(
      path.join(dir, "times.json"),
      JSON.stringify({ files: times }),
    );
    return execFileSync(
      process.execPath,
      [
        PLAN,
        "--files",
        path.join(dir, "files.txt"),
        "--times",
        path.join(dir, "times.json"),
        "--workers",
        "2",
        ...extra,
      ],
      {
        cwd: ROOT,
        encoding: "utf-8",
        env: {
          ...process.env,
          DEN_SHARD_LIMIT_MIN: "",
          DEN_AFFECTED_SHARD_MAX: "",
          ...env,
        },
      },
    ).trim();
  }
  const files = Array.from({ length: 40 }, (_, i) => `tests/f${i}.test.ts`);
  const times = Object.fromEntries(files.map((f) => [f, 60]));

  it("--affected: one shard for a small set", () => {
    expect(plan(files.slice(0, 4), times, ["--affected", "--count"])).toBe("1");
  });

  it("--affected: shards of four minutes at most", () => {
    expect(plan(files, times, ["--affected", "--count"])).toBe("5");
  });

  it("--affected: twelve shards at most, so one pull request leaves runners for the rest", () => {
    const many = Array.from({ length: 200 }, (_, i) => `tests/m${i}.test.ts`);
    const t = Object.fromEntries(many.map((f) => [f, 60]));
    expect(plan(many, t, ["--affected", "--count"])).toBe("12");
  });

  it("the cap is a setting", () => {
    const many = Array.from({ length: 200 }, (_, i) => `tests/m${i}.test.ts`);
    const t = Object.fromEntries(many.map((f) => [f, 60]));
    expect(
      plan(many, t, ["--affected", "--count"], { DEN_AFFECTED_SHARD_MAX: "8" }),
    ).toBe("8");
  });

  it("the whole suite may use twenty-four shards", () => {
    const many = Array.from({ length: 600 }, (_, i) => `tests/m${i}.test.ts`);
    const t = Object.fromEntries(many.map((f) => [f, 60]));
    expect(plan(many, t, ["--count"])).toBe("24");
  });

  it("the whole suite keeps its plan: six shards at least, nine minutes each", () => {
    expect(plan(files, times, ["--count"])).toBe("6");
  });
});

describe("issue 2193: browser tests get shards of their own, and only those install Playwright", () => {
  function cli(files: string[], browser: string[], extra: string[]) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "files.txt"), files.join("\n") + "\n");
    fs.writeFileSync(path.join(dir, "browser.txt"), browser.join("\n") + "\n");
    fs.writeFileSync(
      path.join(dir, "times.json"),
      JSON.stringify({ files: Object.fromEntries(files.map((f) => [f, 60])) }),
    );
    return execFileSync(
      process.execPath,
      [
        PLAN,
        "--files",
        path.join(dir, "files.txt"),
        "--times",
        path.join(dir, "times.json"),
        "--workers",
        "2",
        "--browser-files",
        path.join(dir, "browser.txt"),
        "--affected",
        ...extra,
      ],
      { cwd: ROOT, encoding: "utf-8" },
    ).trim();
  }
  const unit = Array.from({ length: 6 }, (_, i) => `tests/u${i}.test.ts`);
  const pages = Array.from(
    { length: 6 },
    (_, i) => `tests/p${i}.browser.test.ts`,
  );
  const helped = "tests/helped.integration.test.ts";

  it("a shard holds browser tests or none, and says which", () => {
    const files = [...unit, ...pages, helped];
    const browser = [...pages, helped];
    const count = Number(cli(files, browser, ["--count"]));
    expect(count).toBe(2);
    const kinds = Array.from({ length: count }, (_, i) => {
      const got = cli(files, browser, ["--shard", String(i + 1)]).split("\n");
      const needs = cli(files, browser, ["--browser", String(i + 1)]);
      return [
        got.every((f) => browser.includes(f)) ||
          got.every((f) => !browser.includes(f)),
        needs,
      ];
    });
    expect(kinds).toEqual([
      [true, "true"],
      [true, "false"],
    ]);
  });

  it("with no browser list, every shard installs Playwright, as before", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "files.txt"), unit.join("\n") + "\n");
    expect(
      execFileSync(
        process.execPath,
        [
          PLAN,
          "--files",
          path.join(dir, "files.txt"),
          "--affected",
          "--browser",
          "1",
        ],
        { cwd: ROOT, encoding: "utf-8" },
      ).trim(),
    ).toBe("true");
  });

  it("a test that reaches Playwright through a helper is a browser test", () => {
    const sources = {
      "tests/unit/helpers/browser.ts":
        'import { chromium } from "playwright";\n',
      "tests/a.integration.test.ts":
        'import { open } from "./unit/helpers/browser.js";\n',
      "tests/b.test.ts": "export {};\n",
      "tests/c.browser.test.ts": "export {};\n",
      "tests/d.test.ts": 'const t = "playwright";\n',
    };
    const tests = Object.keys(sources).filter((f) => f.endsWith(".test.ts"));
    expect(call<string[]>("browserTests", sources, tests).sort()).toEqual([
      "tests/a.integration.test.ts",
      "tests/c.browser.test.ts",
    ]);
  });
  it("two helpers that import each other, with Playwright behind them: the walk ends, and the test is a browser test", () => {
    const sources = {
      "tests/unit/helpers/a.ts":
        'import { b } from "./b.js";\nimport { chromium } from "playwright";\n',
      "tests/unit/helpers/b.ts": 'import { a } from "./a.js";\n',
      "tests/loop.test.ts": 'import { b } from "./unit/helpers/b.js";\n',
      "tests/plain.test.ts": "export {};\n",
    };
    const tests = Object.keys(sources).filter((f) => f.endsWith(".test.ts"));
    expect(call<string[]>("browserTests", sources, tests)).toEqual([
      "tests/loop.test.ts",
    ]);
  });

  it("a chain forty imports deep is followed to its end", () => {
    const depth = 40;
    const sources: Record<string, string> = {
      "tests/unit/helpers/h0.ts": 'import { chromium } from "playwright";\n',
      "tests/deep.test.ts": `import { h } from "./unit/helpers/h${depth - 1}.js";\n`,
      "tests/plain.test.ts": "export {};\n",
    };
    for (let i = 1; i < depth; i++)
      sources[`tests/unit/helpers/h${i}.ts`] =
        `import { h } from "./h${i - 1}.js";\n`;
    const tests = Object.keys(sources).filter((f) => f.endsWith(".test.ts"));
    expect(call<string[]>("browserTests", sources, tests)).toEqual([
      "tests/deep.test.ts",
    ]);
  });
});
