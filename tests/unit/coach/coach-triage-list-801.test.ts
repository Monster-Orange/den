import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { repoBlocked, triageDeps } from "../../../src/coach/triage-web.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";

const FOOTER = "_Reported from Den_";
const FAKE_GH = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "api") {
  const url = args[1];
  if (url.endsWith("/mute") && args.includes(".visibility")) process.exit(1);
  if (url.endsWith("/labels/triaged")) process.exit(url.includes("bare") ? 1 : 0);
  process.stdout.write(url.includes("open") ? "public\\n" : "private\\n");
  process.exit(0);
}
const flag = (n) => args[args.indexOf(n) + 1];
const search = flag("--search");
let rows = require(process.env.DEN_TEST_ISSUES);
if (search.includes('"Reported from Den" in:body'))
  rows = rows.filter((i) => i.body.includes("Reported from Den"));
rows = rows.sort((a, b) =>
  search.includes("sort:created-asc") ? a.number - b.number : b.number - a.number,
);
process.stdout.write(JSON.stringify(rows.slice(0, Number(flag("--limit")))));
`;

const issue = (number: number, body: string) => ({
  number,
  title: `t${number}`,
  body,
  labels: [],
});

let dir: string;
let oldPath: string | undefined;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-triage-gh-"));
  fs.writeFileSync(path.join(dir, "gh"), FAKE_GH, { mode: 0o755 });
  oldPath = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${oldPath}`;
  process.env.DEN_TEST_ISSUES = path.join(dir, "issues.json");
});
afterEach(() => {
  process.env.PATH = oldPath;
  delete process.env.DEN_TEST_ISSUES;
  fs.rmSync(dir, { recursive: true, force: true });
});

const list = async (rows: ReturnType<typeof issue>[]) => {
  fs.writeFileSync(process.env.DEN_TEST_ISSUES!, JSON.stringify(rows));
  const d = triageDeps(
    () => COACH_DEFAULTS,
    async () => true,
    async () => "told",
  );
  return (await d.list("acme/app"))!.map((i) => i.number);
};

const others = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => issue(from + i, "not from Den"));

describe("issue 801: the triage reaches every open report", () => {
  it("lists a report behind more than 100 other issues", async () => {
    expect(await list([issue(1, FOOTER), ...others(2, 150)])).toContain(1);
  });

  it("lists more than 100 reports, the oldest first", async () => {
    const reports = Array.from({ length: 130 }, (_, i) => issue(i + 1, FOOTER));
    const got = await list(reports);
    expect(got).toHaveLength(130);
    expect(got[0]).toBe(1);
  });
});

describe("issue 801: a repo the agent can't write to is left alone", () => {
  it("public writes off: a public repo is blocked, a private one isn't", async () => {
    expect(await repoBlocked("acme/open", false)).toBe("public_off");
    expect(await repoBlocked("acme/app", false)).toBeNull();
    expect(await repoBlocked("acme/open", true)).toBeNull();
  });

  it("public writes off: a visibility that can't be read blocks the repo", async () => {
    expect(await repoBlocked("acme/mute", false)).toBe("github_failed");
    expect(await repoBlocked("acme/mute", true)).toBeNull();
  });

  it("a repo without the triaged label is blocked", async () => {
    expect(await repoBlocked("acme/bare", true)).toBe("no_label");
  });
});
