import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.join(__dirname, "../../..");
const SCRIPT = path.join(ROOT, "scripts", "brittle-ratchet.mjs");

function call(
  fn: "scan" | "countIn",
  ...args: unknown[]
): Record<string, number[]> {
  const r = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(SCRIPT)}); const a = JSON.parse(process.argv[1]); process.stdout.write(JSON.stringify(m[${JSON.stringify(fn)}](...a)));`,
      JSON.stringify(args),
    ],
    { timeout: 90_000, killSignal: "SIGKILL", encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}
const scan = (src: string) => call("scan", src);
const countIn = (
  src: string,
  file: string,
  allow: { file: string; selector: string; why: string }[],
) => call("countIn", src, file, allow);

const GIT_ENV: NodeJS.ProcessEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
);
GIT_ENV.GIT_CONFIG_GLOBAL = os.devNull;
GIT_ENV.GIT_CONFIG_NOSYSTEM = "1";
GIT_ENV.GIT_AUTHOR_NAME = GIT_ENV.GIT_COMMITTER_NAME = "test";
GIT_ENV.GIT_AUTHOR_EMAIL = GIT_ENV.GIT_COMMITTER_EMAIL = "test@example.invalid";

const made: string[] = [];
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]) {
  const r = spawnSync("git", args, {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: dir,
    env: GIT_ENV,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
}
function commit(dir: string, files: Record<string, string>) {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--allow-empty", "-m", "change");
}
function repo(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brittle-prose-"));
  made.push(dir);
  git(dir, "init", "-q", "-b", "main");
  commit(dir, { "README.md": "x\n", ...files });
  git(dir, "checkout", "-q", "-b", "pr");
  return dir;
}
function judged(dir: string) {
  const r = spawnSync(
    process.execPath,
    [SCRIPT, "--root", dir, "--base", "main", "--json"],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: dir,
      env: GIT_ENV,
      encoding: "utf8",
    },
  );
  return {
    code: r.status,
    ...(JSON.parse(r.stdout) as {
      failures: { file: string; kind: string; lines: number[] }[];
      pending: { file: string; selector: string; why: string }[];
    }),
  };
}

const GATE_OLD = [
  "export async function run(ctx) {",
  "  const d = await ctx.doctor();",
  "  const c = d.checks.find((x) => x?.id === 'push_contact');",
  "  const ok = /push services are given https:\\/\\/\\S+ as the contact/.test(c?.detail ?? '');",
  "  return { ok };",
  "}",
  "",
].join("\n");
const GATE_NEW = [
  "export async function run(ctx) {",
  "  const d = await ctx.doctor();",
  "  const c = d.checks.find((x) => x?.id === 'push_contact');",
  "  const ok = c?.status === 'ok' && c?.code === 'push_contact_https';",
  "  return { ok };",
  "}",
  "",
].join("\n");

describe("issue 2208: the ratchet counts every assert on an English sentence", () => {
  it("gate 367's three doctor-sentence regexes, as they stand at dc283e505, trip it", () => {
    const src = [
      "const https = /push services are given https:\\/\\/\\S+ as the contact/.test(",
      "  push,",
      ");",
      "const mailto =",
      "  /push alerts may not reach phones: with no https address, push services are given mailto:\\S+ as the contact/.test(",
      "    push,",
      "  );",
      "const row = {",
      "  ok: /Set one in Settings › Den's address .*web url https:\\/\\//.test(",
      "    push,",
      "  ),",
      "};",
      "",
    ].join("\n");
    expect(scan(src).englishAsserts).toEqual([1, 5, 9]);
  });

  it.each([
    ["a regex test", "const ok = /asked the lead to wait/.test(t);"],
    ["includes", 'const ok = text.includes("Saved your changes");'],
    ["strict compare", 'const ok = c.detail === "Set one in Settings";'],
    ["not-equal compare", 'if (row.text !== "No agents here yet") fail();'],
    ["startsWith", 'const ok = line.startsWith("Install mode: personal");'],
    ["search", "const at = page.search(/kept for seven days/);"],
    [
      "a parse of a sentence",
      "const m = /box low on memory: (\\d+) MB free/.exec(r);",
    ],
    ["match", "const m = out.match(/resumed (\\d+), failed (\\d+)/);"],
  ])("counts %s on English words", (_k, line) => {
    expect(scan(`${line}\n`).englishAsserts).toEqual([1]);
  });

  it.each([
    ["an id", 'const ok = c.id === "push_contact";'],
    ["a status", 'const ok = c.status === "ok";'],
    ["a key", 'const ok = keys.includes("settings.push.wait");'],
    ["a one-word regex", "const ok = /^\\s*push\\s+[✓⚠]/.test(l);"],
    ["a data- selector", "const ok = html.includes('data-state=\"saved\"');"],
    [
      "a parse of an address",
      "const m = /github\\.com[/:]([\\w.-]+)$/.exec(u);",
    ],
    ["one-word alternatives", "const ok = /auto|scroll/.test(style);"],
    ["a comment", '// const ok = text.includes("Saved your changes");'],
  ])("leaves %s alone", (_k, line) => {
    expect(scan(`${line}\n`).englishAsserts).toEqual([]);
  });

  it("the old form of a gate fails a change; the structured form passes", () => {
    const red = repo({ "gate/367.mjs": GATE_NEW });
    commit(red, { "gate/367.mjs": GATE_OLD });
    const r = judged(red);
    expect(r.code).toBe(1);
    expect(r.failures.map((f) => [f.file, f.kind])).toEqual([
      ["gate/367.mjs", "englishAsserts"],
    ]);
    const green = repo({ "gate/367.mjs": GATE_OLD });
    commit(green, { "gate/367.mjs": GATE_NEW });
    expect(judged(green).code).toBe(0);
  });

  it("reads unit and integration tests, not only browser tests", () => {
    const dir = repo({});
    commit(dir, {
      "tests/unit/cli/x.test.ts":
        'expect(out).toContain("Saved your changes");\n',
      "tests/unit/cli/y.integration.test.ts":
        "expect(err).toMatch(/could not reach the hub/);\n",
    });
    const r = judged(dir);
    expect(r.code).toBe(1);
    expect(r.failures.map((f) => f.file).sort()).toEqual([
      "tests/unit/cli/x.test.ts",
      "tests/unit/cli/y.integration.test.ts",
    ]);
  });
});

describe("issue 2208: business-critical wording, listed in the allow-list file", () => {
  const TEST = [
    'it("shows the licence notice", () => {',
    '  expect(text).toContain("Licensed under the Apache License");',
    "});",
    'it("shows the plan", () => {',
    '  expect(text).toContain("Your plan renews monthly");',
    "});",
    "",
  ].join("\n");
  const GATE = [
    "export const clauses = [",
    '  "doctor shows no secret",',
    '  "the page names its owner",',
    "];",
    "export function expect(r) {",
    "  return [",
    "    {",
    "      clause: clauses[0],",
    '      ok: !r.lines.some((l) => l.includes("begins with sk live")),',
    "    },",
    "    {",
    "      clause: clauses[1],",
    '      ok: r.owner === "the person who made it",',
    "    },",
    "  ];",
    "}",
    "",
  ].join("\n");
  const entry = (file: string, selector: string, why: string) => ({
    file,
    selector,
    why,
  });

  it("an assert in a listed test is not counted; the same assert in an unlisted test is", () => {
    const allow = [
      entry("tests/unit/legal.test.ts", "shows the licence notice", "legal"),
    ];
    expect(
      countIn(TEST, "tests/unit/legal.test.ts", allow).englishAsserts,
    ).toEqual([5]);
    expect(
      countIn(TEST, "tests/unit/legal.test.ts", []).englishAsserts,
    ).toEqual([2, 5]);
    expect(
      countIn(TEST, "tests/unit/other.test.ts", allow).englishAsserts,
    ).toEqual([2, 5]);
  });

  it("a gate's clause is listed by its text, though the gate names it by index", () => {
    const allow = [entry("gate/335.mjs", "doctor shows no secret", "security")];
    expect(countIn(GATE, "gate/335.mjs", allow).englishAsserts).toEqual([13]);
    expect(countIn(GATE, "gate/335.mjs", []).englishAsserts).toEqual([9, 13]);
  });

  it("an entry without one of the four reasons excuses nothing", () => {
    const allow = [
      entry(
        "tests/unit/legal.test.ts",
        "shows the licence notice",
        "it reads better",
      ),
    ];
    expect(
      countIn(TEST, "tests/unit/legal.test.ts", allow).englishAsserts,
    ).toEqual([2, 5]);
  });

  it("a gate's setup assert is named by the clause that reads the field it sets", () => {
    const SET = [
      "export const clauses = [",
      '  "the agent gets the comment once",',
      '  "a comment from its person clears the bell",',
      "];",
      "export async function run(ctx, r) {",
      "  const typed = await ctx.typed();",
      "  r.own = /from your own person here/.test(typed);",
      '  r.twice = typed.includes("typed into the agent twice");',
      ...Array.from({ length: 20 }, (_, i) => `  r.n${i} = ${i};`),
      "}",
      "export function expect(r) {",
      "  const q = r ?? {};",
      "  const c1 = q.n1 === 1 && !q.twice;",
      "  let row2;",
      "  if (c1 && !q.own) row2 = { ok: false };",
      "  else",
      "    row2 = {",
      "      ok: c1 && q.own === true,",
      "    };",
      "  return [",
      "    { clause: clauses[0], ok: c1 },",
      "    { clause: clauses[1], ...row2 },",
      "  ];",
      "}",
      "",
    ].join("\n");
    const all = countIn(SET, "gate/0.mjs", []).englishAsserts;
    expect(all).toEqual([7, 8]);
    const by = (selector: string) =>
      countIn(SET, "gate/0.mjs", [entry("gate/0.mjs", selector, "legal")])
        .englishAsserts;
    expect(by("a comment from its person clears the bell")).toEqual([8]);
    expect(by("the agent gets the comment once")).toEqual([7, 8]);
  });

  it("an entry with no selector excuses nothing, not every unnamed assert", () => {
    const SETUP = [
      "export function setup(r) {",
      '  return r.header === "Licensed under the Apache License";',
      "}",
      "",
    ].join("\n");
    for (const selector of [null, "", "  "]) {
      const allow = [
        { file: "gate/0.mjs", selector, why: "legal" },
      ] as unknown as Parameters<typeof countIn>[2];
      expect(countIn(SETUP, "gate/0.mjs", allow).englishAsserts).toEqual([2]);
    }
  });

  it("every run prints each allow-list entry with the lines it excused", () => {
    const dir = repo({});
    commit(dir, {
      "tests/unit/legal.test.ts": TEST,
      ".brittle-allow.json": JSON.stringify({
        wording: [
          entry(
            "tests/unit/legal.test.ts",
            "shows the licence notice",
            "legal",
          ),
          entry("tests/unit/gone.test.ts", "an old notice", "consent"),
        ],
      }),
    });
    const r = spawnSync(
      process.execPath,
      [SCRIPT, "--root", dir, "--base", "main"],
      {
        timeout: 90_000,
        killSignal: "SIGKILL",
        cwd: dir,
        env: GIT_ENV,
        encoding: "utf8",
      },
    );
    const out = `${r.stdout}${r.stderr}`;
    expect(out).toMatch(
      /tests\/unit\/legal\.test\.ts .*shows the licence notice.*legal.*\b2\b/,
    );
    expect(out).toMatch(
      /tests\/unit\/gone\.test\.ts .*an old notice.*consent.*no lines/,
    );
    const j = JSON.parse(
      spawnSync(
        process.execPath,
        [SCRIPT, "--root", dir, "--base", "main", "--json"],
        {
          timeout: 90_000,
          killSignal: "SIGKILL",
          cwd: dir,
          env: GIT_ENV,
          encoding: "utf8",
        },
      ).stdout,
    ) as {
      allowed: {
        file: string;
        selector: string;
        why: string;
        lines: number[];
      }[];
    };
    expect(j.allowed).toEqual([
      {
        file: "tests/unit/legal.test.ts",
        selector: "shows the licence notice",
        why: "legal",
        lines: [2],
      },
      {
        file: "tests/unit/gone.test.ts",
        selector: "an old notice",
        why: "consent",
        lines: [],
      },
    ]);
  });

  it("an entry the change adds excuses nothing in that change; on the base, it does", () => {
    const one = TEST.split("\n").slice(0, 3).join("\n") + "\n";
    const allow = JSON.stringify({
      wording: [
        entry("tests/unit/legal.test.ts", "shows the licence notice", "legal"),
      ],
    });
    const same = repo({});
    commit(same, {
      "tests/unit/legal.test.ts": one,
      ".brittle-allow.json": allow,
    });
    const r = judged(same);
    expect([r.code, r.pending.map((e) => e.selector)]).toEqual([
      1,
      ["shows the licence notice"],
    ]);
    const merged = repo({ ".brittle-allow.json": allow });
    commit(merged, { "tests/unit/legal.test.ts": one });
    expect([judged(merged).code, judged(merged).pending]).toEqual([0, []]);
    const unlisted = repo({});
    commit(unlisted, { "tests/unit/legal.test.ts": one });
    expect(judged(unlisted).code).toBe(1);
  });

  it("an English assert removed in one file doesn't pay for a new one in another", () => {
    const dir = repo({
      "tests/unit/a.test.ts":
        'it("a", () => {\n  expect(t).toContain("Saved your changes");\n});\n',
      "tests/unit/b.test.ts": 'it("b", () => {\n  expect(n).toBe(1);\n});\n',
    });
    commit(dir, {
      "tests/unit/a.test.ts": 'it("a", () => {\n  expect(n).toBe(1);\n});\n',
      "tests/unit/b.test.ts":
        'it("b", () => {\n  expect(t).toContain("Your plan renews monthly");\n});\n',
    });
    const r = judged(dir);
    expect([r.code, r.failures.map((f) => [f.file, f.kind])]).toEqual([
      1,
      [["tests/unit/b.test.ts", "englishAsserts"]],
    ]);
  });
});

describe("issue 2208: a new or reworded English assert fails even when the count holds", () => {
  const SAVED =
    'it("saves", () => {\n  expect(t).toContain("Saved your changes");\n});\n';
  const REWORDED =
    'it("saves", () => {\n  expect(t).toContain("Your changes were saved");\n});\n';
  const failed = (dir: string) => {
    const r = judged(dir);
    return [r.code, r.failures.map((f) => [f.file, f.kind, f.lines])];
  };

  it("a reworded literal fails", () => {
    const dir = repo({ "tests/unit/a.test.ts": SAVED });
    commit(dir, { "tests/unit/a.test.ts": REWORDED });
    expect(failed(dir)).toEqual([
      1,
      [["tests/unit/a.test.ts", "englishAsserts", [2]]],
    ]);
  });

  it("a reword that shortens the literal fails", () => {
    const dir = repo({
      "tests/unit/a.test.ts": 'expect(t).toBe("Save the changes now");\n',
    });
    commit(dir, {
      "tests/unit/a.test.ts": 'expect(t).toBe("Save the changes");\n',
    });
    expect(failed(dir)).toEqual([
      1,
      [["tests/unit/a.test.ts", "englishAsserts", [1]]],
    ]);
  });

  it("copy that shrinks elsewhere in the diff doesn't excuse a new assert on its words", () => {
    const dir = repo({
      "tests/unit/a.test.ts": 'expect(t).toBe("Open the door please");\n',
      "src/i18n/en.js": 'export const s = "Save the changes now";\n',
    });
    commit(dir, {
      "src/i18n/en.js": 'export const s = "Save";\n',
      "tests/unit/a.test.ts": 'expect(t).toBe("Save the changes");\n',
    });
    expect(failed(dir)[0]).toBe(1);
  });

  it("an assert edited in place fails, though its words stay", () => {
    const dir = repo({ "tests/unit/a.test.ts": SAVED });
    commit(dir, {
      "tests/unit/a.test.ts": SAVED.replace("expect(t)", "expect(page)"),
    });
    expect(failed(dir)).toEqual([
      1,
      [["tests/unit/a.test.ts", "englishAsserts", [2]]],
    ]);
  });

  it("an unchanged assert moved within its file passes", () => {
    const OTHER = 'it("other", () => {\n  expect(n).toBe(1);\n});\n';
    const dir = repo({ "tests/unit/a.test.ts": SAVED + OTHER });
    commit(dir, { "tests/unit/a.test.ts": OTHER + SAVED });
    expect(failed(dir)).toEqual([0, []]);
  });

  it("an edit to an earlier line of a multi-line assert fails", () => {
    const WRAPPED = (subject: string) =>
      `it("p", () => {\n  expect(\n    ${subject},\n  ).toContain("the page is ready now");\n});\n`;
    const dir = repo({ "tests/unit/a.test.ts": WRAPPED("out") });
    commit(dir, { "tests/unit/a.test.ts": WRAPPED("other") });
    expect(failed(dir)).toEqual([
      1,
      [["tests/unit/a.test.ts", "englishAsserts", [4]]],
    ]);
  });

  it("an edit elsewhere in the file passes", () => {
    const dir = repo({ "tests/unit/a.test.ts": SAVED });
    commit(dir, { "tests/unit/a.test.ts": "const n = 1;\n" + SAVED });
    expect(failed(dir)).toEqual([0, []]);
  });

  it("the same assert moved to a new file passes", () => {
    const dir = repo({ "tests/unit/a.test.ts": SAVED });
    fs.rmSync(path.join(dir, "tests/unit/a.test.ts"));
    commit(dir, {
      "tests/unit/b.test.ts":
        'import { x } from "./x";\nconst one = 1;\nconst two = 2;\n' + SAVED,
    });
    expect(failed(dir)).toEqual([0, []]);
  });

  it("a test split out into a new file, wrapped, passes", () => {
    const dir = repo({
      "tests/unit/x.test.ts":
        'it("keeps", () => {\n  expect(t).toBe("Open the door please");\n});\n' +
        SAVED,
    });
    commit(dir, {
      "tests/unit/x.test.ts":
        'it("keeps", () => {\n  expect(t).toBe("Open the door please");\n});\n',
      "tests/unit/w.test.ts":
        'import { t } from "./t";\nit("saves", () => {\n  expect(t).toContain(\n    "Saved your changes",\n  );\n});\n',
    });
    expect(failed(dir)).toEqual([0, []]);
  });

  const KEEPS =
    'it("keeps", () => {\n  expect(t).toBe("Open the door please");\n});\n';
  const split = (saves: string) => {
    const dir = repo({ "tests/unit/x.test.ts": KEEPS + SAVED });
    fs.rmSync(path.join(dir, "tests/unit/x.test.ts"));
    commit(dir, {
      "tests/unit/y.test.ts":
        'import { a } from "./a";\nconst n = 1;\n' + KEEPS,
      "tests/unit/z.test.ts":
        'import { b } from "./b";\nconst m = 2;\n' + saves,
    });
    return failed(dir);
  };

  it("one file split into two new files passes", () => {
    expect(split(SAVED)).toEqual([0, []]);
  });

  it("the same split with one literal reworded fails on that literal", () => {
    expect(split(REWORDED)).toEqual([
      1,
      [["tests/unit/z.test.ts", "englishAsserts", [4]]],
    ]);
  });

  it("the same assert wrapped over several lines passes", () => {
    const dir = repo({ "tests/unit/a.test.ts": SAVED });
    commit(dir, {
      "tests/unit/a.test.ts":
        'it("saves", () => {\n  expect(t).toContain(\n    "Saved your changes",\n  );\n});\n',
    });
    expect(failed(dir)).toEqual([0, []]);
  });

  it("a reworded literal in a test the base allow-lists passes", () => {
    const dir = repo({
      "tests/unit/a.test.ts": SAVED,
      ".brittle-allow.json": JSON.stringify({
        wording: [
          { file: "tests/unit/a.test.ts", selector: "saves", why: "consent" },
        ],
      }),
    });
    commit(dir, { "tests/unit/a.test.ts": REWORDED });
    expect(failed(dir)).toEqual([0, []]);
  });
});
