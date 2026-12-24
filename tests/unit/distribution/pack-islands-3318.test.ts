import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parse } from "yaml";

const ENGINE = path.resolve(__dirname, "../../..");
const CHECK = path.join(ENGINE, "scripts/check-packed-islands.mjs");
const ENTRIES = ["coach.js", "query.js", "settings.js"];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-3318-"));

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function tarball(tag: string, files: Record<string, string>): string {
  const root = path.join(tmp, tag);
  const src = path.join(root, "package/src");
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(src, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const out = path.join(tmp, `${tag}.tgz`);
  execFileSync("tar", ["-czf", out, "-C", root, "package"], {
    timeout: 60_000,
  });
  return out;
}

const island = (n: string) => `ui/server/public/islands/${n}`;
const built = (...names: string[]) =>
  Object.fromEntries(names.map((n) => [island(n), ""]));
const full = () => built(...ENTRIES);

const check = (file: string) =>
  spawnSync(process.execPath, [CHECK, file], {
    encoding: "utf-8",
    timeout: 60_000,
  });

const missing = (tag: string, files: Record<string, string>) => {
  const r = check(tarball(tag, files));
  return {
    status: r.status,
    names: r.stderr.match(/(?<=missing_island )\S+/g),
  };
};

describe("issue 3318: the packed tarball carries the built islands", () => {
  it("passes a tarball that has every file that is loaded", () => {
    expect(missing("full", full()).status).toBe(0);
  });

  it.each(ENTRIES)("fails a tarball without %s, and names it", (gone) => {
    const rest = ENTRIES.filter((n) => n !== gone);
    expect(missing(`no-${gone}`, built(...rest))).toEqual({
      status: 1,
      names: [gone],
    });
  });

  it("fails when a chunk an entry imports is not there", () => {
    const files = {
      ...full(),
      [island("coach.js")]: 'import{a}from"./chunk-A.js";',
      [island("chunk-A.js")]: 'const b=()=>import("./chunk-B.js");',
    };
    expect(missing("no-chunk", files)).toEqual({
      status: 1,
      names: ["chunk-B.js"],
    });
  });

  it("fails when a page loads a built file that is not there", () => {
    const files = {
      ...full(),
      "coach/ui/later.js": 'await import("/islands/later.js");',
    };
    expect(missing("no-page", files)).toEqual({
      status: 1,
      names: ["later.js"],
    });
  });

  it("the release pack job builds the islands, packs, then checks", () => {
    const flow = parse(
      fs.readFileSync(
        path.join(ENGINE, ".github/workflows/release-gates.yml"),
        "utf-8",
      ),
    ) as { jobs: { pack: { steps: { run?: string }[] } } };
    const script = flow.jobs.pack.steps.map((s) => s.run ?? "").join("\n");
    const at = [
      "npm run build:islands",
      "npm pack ",
      "scripts/check-packed-islands.mjs",
    ].map((c) => script.indexOf(c));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
});
