import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const jobs = (
  yaml.parse(
    fs.readFileSync(
      path.join(process.cwd(), ".github", "workflows", "release.yml"),
      "utf8",
    ),
  ) as { jobs: Record<string, { steps: { run?: string }[] }> }
).jobs;
const [script] = jobs["github-release"].steps.flatMap((s) => s.run ?? []);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3484-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.writeFileSync(
  path.join(dir, "gh"),
  '#!/bin/sh\necho "$*" >> "$CALLS.$2"\n[ "$2" = list ] && cat "$TAGS"\nexit 0\n',
  { mode: 0o755 },
);

function release(tag: string, published: string[]) {
  const calls = path.join(dir, "calls");
  const tags = path.join(dir, "tags");
  for (const verb of ["list", "create"])
    fs.rmSync(`${calls}.${verb}`, { force: true });
  fs.writeFileSync(tags, published.map((t) => `${t}\n`).join(""));
  const run = spawnSync("bash", ["-e", "-c", script], {
    cwd: dir,
    timeout: 30_000,
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      CALLS: calls,
      TAGS: tags,
      TAG: tag,
      TARBALL: "den.tgz",
      KNOWN: "",
      GITHUB_REPOSITORY: "acme/den",
    },
  });
  const said = (verb: string) =>
    fs.existsSync(`${calls}.${verb}`)
      ? fs.readFileSync(`${calls}.${verb}`, "utf8").trim()
      : undefined;
  const create = said("create");
  return {
    status: run.status,
    out: run.stdout,
    list: said("list"),
    create,
    start: /--notes-start-tag (\S+)/.exec(create ?? "")?.[1],
  };
}

describe("release.yml: the release notes start at the previous stable version (issue 3484)", () => {
  it.each([
    [
      "release tags on release branches",
      "v0.4.129",
      ["v0.4.117", "v0.4.128", "v0.4.129-dev.4", "v0.4.129"],
      "v0.4.128",
    ],
    [
      "versions that sort differently as text",
      "v0.4.100",
      ["v0.4.9", "v0.4.99", "den-ui/v0.9.0", "v0.5.0"],
      "v0.4.99",
    ],
    [
      "a dev tag of the previous version never counts",
      "v0.4.130",
      ["v0.4.129", "v0.4.129-dev.4"],
      "v0.4.129",
    ],
  ])("%s", (_, tag, published, start) => {
    const got = release(tag, published);
    expect([got.status, got.start]).toEqual([0, start]);
    expect(got.list).toContain("--exclude-drafts");
  });

  it("stops red, with no release, when no earlier stable version is found", () => {
    const got = release("v0.4.129", ["v0.4.129-dev.4", "v0.4.130"]);
    expect(got.status).toBe(1);
    expect(got.create).toBeUndefined();
    expect(got.out).toContain("::error::");
  });
});
