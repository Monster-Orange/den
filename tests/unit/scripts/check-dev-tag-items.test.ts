import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const SCRIPT = path.join(process.cwd(), "scripts", "check-dev-tag-items.mjs");
const ZERO = "0".repeat(40);
const MARKER = "scope: full";
const BAD_ITEMS = "items: full";
const FORM = "items: 2886, 2307";
const CHILD_MS = 30_000;

let repo: string;
let head: string;

const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "tag.gpgSign=false", "-c", "commit.gpgSign=false", ...args],
    {
      cwd: repo,
      encoding: "utf-8",
      timeout: CHILD_MS,
      killSignal: "SIGKILL",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@example.com",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@example.com",
      },
    },
  ).trim();

function tag(name: string, message: string): string {
  git("tag", "-a", "--cleanup=verbatim", name, "-m", message);
  return git("rev-parse", `refs/tags/${name}`);
}

function push(lines: string[]) {
  return spawnSync("node", [SCRIPT], {
    cwd: repo,
    encoding: "utf-8",
    timeout: CHILD_MS,
    killSignal: "SIGKILL",
    input: lines.map((l) => `${l}\n`).join(""),
  });
}

function pushTag(name: string, sha: string) {
  return push([`refs/tags/${name} ${sha} refs/tags/${name} ${ZERO}`]);
}

beforeAll(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), "dev-tag-items-"));
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "start");
  head = git("rev-parse", "HEAD");
});

afterAll(() => {
  fs.rmSync(repo, { recursive: true, force: true });
});

describe("pushing a dev tag", () => {
  it("passes with an items line", () => {
    const sha = tag("v1.2.3-dev.1", "1.2.3-dev.1\n\nitems: 2886\n");
    const r = pushTag("v1.2.3-dev.1", sha);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("refuses one with no items", () => {
    const sha = tag("v1.2.3-dev.4", "1.2.3-dev.4\n\nThe release candidate.\n");
    const r = pushTag("v1.2.3-dev.4", sha);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("v1.2.3-dev.4");
    expect(r.stderr).toContain(MARKER);
    expect(r.stderr.trim().split("\n")).toHaveLength(1);
  });

  it("passes with the full-run marker", () => {
    const sha = tag(
      "v1.2.3-dev.5",
      `1.2.3-dev.5\n\n${MARKER}\nThe whole release bed, on purpose.\n`,
    );
    expect(pushTag("v1.2.3-dev.5", sha).status).toBe(0);
  });

  it("refuses an items line the release bed can't read", () => {
    const sha = tag("v1.2.3-dev.6", `1.2.3-dev.6\n\n${BAD_ITEMS}\n`);
    const r = pushTag("v1.2.3-dev.6", sha);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`'${BAD_ITEMS}'`);
  });

  it("refuses an unreadable items line even with the full-run marker", () => {
    const sha = tag("v1.2.3-dev.7", `1.2.3-dev.7\n\n${MARKER}\nitems: soon\n`);
    expect(pushTag("v1.2.3-dev.7", sha).status).toBe(1);
  });

  it("reads only the first items line, as the release bed does", () => {
    const sha = tag(
      "v1.2.3-dev.8",
      "1.2.3-dev.8\n\nItems: none yet\nitems: 12\n",
    );
    expect(pushTag("v1.2.3-dev.8", sha).status).toBe(1);
  });

  it("refuses a lightweight dev tag", () => {
    git("tag", "v1.2.3-dev.9");
    const r = pushTag("v1.2.3-dev.9", head);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(MARKER);
  });

  it("checks each dev tag in one push", () => {
    const good = git("rev-parse", "refs/tags/v1.2.3-dev.1");
    const bad = git("rev-parse", "refs/tags/v1.2.3-dev.4");
    const r = push([
      `refs/tags/v1.2.3-dev.1 ${good} refs/tags/v1.2.3-dev.1 ${ZERO}`,
      `refs/tags/v1.2.3-dev.4 ${bad} refs/tags/v1.2.3-dev.4 ${ZERO}`,
    ]);
    expect(r.status).toBe(1);
    expect(r.stderr).not.toMatch(/dev\.1/);
  });
});

describe("the items line the release scripts read", () => {
  it.each([
    ["one issue", 1, "items: 2886"],
    ["a comma list", 2, "items: 2886, 2307"],
    ["a comma list without spaces", 3, "items:2886,2307"],
    ["a space list", 4, "items: 2886 2307"],
    ["a trailing space", 5, "items: 2886, 2307 "],
  ])("passes %s", (_, n, line) => {
    const name = `v1.2.4-dev.${n}`;
    const sha = tag(name, `${name}\n\nThe candidate.\n${line}\n`);
    const r = pushTag(name, sha);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("passes with the full-run marker and no items line", () => {
    const sha = tag("v1.2.5-dev.1", `1.2.5-dev.1\n\n${MARKER}\n`);
    expect(pushTag("v1.2.5-dev.1", sha).status).toBe(0);
  });

  it.each([
    ["the items = [..] form", 1, "items = [2886, 2307]"],
    ["a capitalised Items:", 2, "Items: 2886, 2307"],
    ["an indented items:", 3, "  items: 2886, 2307"],
    ["a tab-indented items:", 4, "\titems: 2886"],
    ["issue numbers with #", 5, "items: #2886, #2307"],
    ["bare #NNN in the text", 6, "Carries #2886 and #2307."],
    ["a space before the colon", 7, "items : 2886"],
    ["an empty items line", 8, "items:"],
  ])("refuses %s", (_, n, line) => {
    const name = `v1.2.6-dev.${n}`;
    const sha = tag(name, `${name}\n\n${line}\n`);
    const r = pushTag(name, sha);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(name);
    expect(r.stderr).toContain(FORM);
  });

  it.each([
    ["an indented marker", 1, "  scope: full"],
    ["a capitalised marker", 2, "Scope: full"],
    ["a marker with more after it", 3, "scope: fullest"],
  ])("refuses %s as the full-run marker", (_, n, line) => {
    const name = `v1.2.7-dev.${n}`;
    const sha = tag(name, `${name}\n\n${line}\n`);
    const r = pushTag(name, sha);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(MARKER);
  });

  it("refuses a misspelt items line ahead of a good one, since the cut reads the first", () => {
    const sha = tag("v1.2.8-dev.1", "1.2.8-dev.1\n\nItems: 1\nitems: 2886\n");
    const r = pushTag("v1.2.8-dev.1", sha);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(FORM);
  });

  it("refuses an items line with a carriage return", () => {
    const sha = tag("v1.2.8-dev.2", "1.2.8-dev.2\n\nitems: 2886\r\n");
    expect(pushTag("v1.2.8-dev.2", sha).status).toBe(1);
  });
});

describe("leaves other pushes alone", () => {
  it("ignores a release tag with no items", () => {
    const sha = tag("v1.2.3", "1.2.3\n");
    expect(pushTag("v1.2.3", sha).status).toBe(0);
  });

  it("ignores a branch push", () => {
    const r = push([`refs/heads/main ${head} refs/heads/main ${ZERO}`]);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
  });

  it("ignores deleting a dev tag", () => {
    expect(
      push([`(delete) ${ZERO} refs/tags/v1.2.3-dev.4 ${head}`]).status,
    ).toBe(0);
  });

  it("passes an empty push", () => {
    expect(push([]).status).toBe(0);
  });
});

describe("the pre-push hook", () => {
  const hook = path.join(process.cwd(), ".husky", "pre-push");
  const runHook = (lines: string[]) =>
    spawnSync("sh", [hook], {
      cwd: repo,
      encoding: "utf-8",
      timeout: CHILD_MS,
      killSignal: "SIGKILL",
      input: lines.map((l) => `${l}\n`).join(""),
      env: {
        ...process.env,
        DEN_HOOK_ROOT: process.cwd(),
        DEN_PREPUSH_FAST: "0",
        DEN_PREPUSH_PR: "0",
        DEN_PREPUSH_FILES: "0",
      },
    });

  it("refuses a dev tag with no items before any other check", () => {
    const sha = git("rev-parse", "refs/tags/v1.2.3-dev.4");
    const r = runHook([
      `refs/tags/v1.2.3-dev.4 ${sha} refs/tags/v1.2.3-dev.4 ${ZERO}`,
    ]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("v1.2.3-dev.4");
    expect(r.stderr).toContain(MARKER);
  });

  it("lets a dev tag with items through", () => {
    const sha = git("rev-parse", "refs/tags/v1.2.3-dev.1");
    const r = runHook([
      `refs/tags/v1.2.3-dev.1 ${sha} refs/tags/v1.2.3-dev.1 ${ZERO}`,
    ]);
    expect(r.stderr).not.toContain(MARKER);
  });
});
