import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runCommand } from "../../../src/updates/den-update.js";
import {
  pinOf,
  pullRemotePin,
  readRemotePin,
} from "../../../src/updates/distribution-pin.js";

const NAME = "@acme/engine";
const tmp: string[] = [];

const git = (cwd: string, ...a: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      ...a,
    ],
    { cwd, encoding: "utf8" },
  );

const write = (dir: string, pin: string, extra = "") => {
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ dependencies: { [NAME]: pin } }),
  );
  if (extra) fs.writeFileSync(path.join(dir, "extra.txt"), extra);
};

function team() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "dist-pin-"));
  tmp.push(base);
  const origin = path.join(base, "origin.git");
  const maint = path.join(base, "maint");
  const mine = path.join(base, "mine");
  fs.mkdirSync(maint);
  git(base, "init", "--bare", "-b", "main", origin);
  git(maint, "init", "-b", "main");
  git(maint, "remote", "add", "origin", origin);
  write(maint, "1.2.0");
  git(maint, "add", ".");
  git(maint, "commit", "-m", "pin 1.2.0");
  git(maint, "push", "origin", "main");
  git(base, "clone", origin, mine);
  const move = (pin: string) => {
    write(maint, pin);
    git(maint, "commit", "-am", `pin ${pin}`);
    git(maint, "push", "origin", "main");
  };
  return { base, origin, maint, mine, move };
}

afterAll(() => {
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

describe("pinOf", () => {
  it("reads an exact pin, a range's floor, and nothing", () => {
    const j = (v: string) => JSON.stringify({ dependencies: { [NAME]: v } });
    expect(pinOf(j("1.4.2"), NAME)).toBe("1.4.2");
    expect(pinOf(j("^1.4.2"), NAME)).toBe("1.4.2");
    expect(pinOf("{}", NAME)).toBeNull();
    expect(pinOf("not json", NAME)).toBeNull();
  });
});

describe("readRemotePin (acceptance 1: the source is the default branch)", () => {
  it("reads the pin the maintainer pushed, not the local file", async () => {
    const t = team();
    t.move("1.3.0");
    const r = await readRemotePin(t.mine, NAME, runCommand);
    expect(r).toEqual({ version: "1.3.0", ref: "origin/main" });
    expect(
      JSON.parse(fs.readFileSync(path.join(t.mine, "package.json"), "utf8"))
        .dependencies[NAME],
    ).toBe("1.2.0");
  });

  it("is null with no git, no remote, or an unreachable remote", async () => {
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), "dist-plain-"));
    tmp.push(plain);
    write(plain, "1.2.0");
    expect(await readRemotePin(plain, NAME, runCommand)).toBeNull();
    const t = team();
    fs.rmSync(t.origin, { recursive: true, force: true });
    expect(await readRemotePin(t.mine, NAME, runCommand)).toBeNull();
  });
});

describe("pullRemotePin (acceptance 2: fast-forward only, never over local work)", () => {
  it("fast-forwards a clean tree and commits nothing", async () => {
    const t = team();
    t.move("1.3.0");
    const before = git(t.mine, "rev-parse", "HEAD").trim();
    await readRemotePin(t.mine, NAME, runCommand);
    const r = await pullRemotePin(t.mine, "origin/main", runCommand);
    expect(r).toEqual({ ok: true });
    expect(
      pinOf(fs.readFileSync(path.join(t.mine, "package.json"), "utf8"), NAME),
    ).toBe("1.3.0");
    expect(git(t.mine, "rev-list", "--count", `${before}..HEAD`).trim()).toBe(
      "1",
    );
    expect(git(t.mine, "log", "-1", "--format=%an", "HEAD").trim()).toBe("t");
    expect(git(t.mine, "rev-parse", "HEAD")).toBe(
      git(t.mine, "rev-parse", "origin/main"),
    );
  });

  it("stops on a dirty tree, with the code and the file, and changes nothing", async () => {
    const t = team();
    t.move("1.3.0");
    fs.appendFileSync(path.join(t.mine, "package.json"), "\n");
    const head = git(t.mine, "rev-parse", "HEAD");
    await readRemotePin(t.mine, NAME, runCommand);
    const r = await pullRemotePin(t.mine, "origin/main", runCommand);
    expect(r).toMatchObject({ ok: false, code: "dirty" });
    expect(git(t.mine, "rev-parse", "HEAD")).toBe(head);
    expect(fs.readFileSync(path.join(t.mine, "package.json"), "utf8")).toMatch(
      /\n$/,
    );
  });

  it("stops on a diverged tree and leaves local commits alone", async () => {
    const t = team();
    write(t.mine, "1.2.0", "mine");
    git(t.mine, "add", ".");
    git(t.mine, "commit", "-m", "local");
    t.move("1.3.0");
    const head = git(t.mine, "rev-parse", "HEAD");
    await readRemotePin(t.mine, NAME, runCommand);
    const r = await pullRemotePin(t.mine, "origin/main", runCommand);
    expect(r).toMatchObject({ ok: false, code: "diverged" });
    expect(git(t.mine, "rev-parse", "HEAD")).toBe(head);
  });

  it("stops when the tree is on another branch", async () => {
    const t = team();
    t.move("1.3.0");
    git(t.mine, "checkout", "-b", "side");
    await readRemotePin(t.mine, NAME, runCommand);
    const r = await pullRemotePin(t.mine, "origin/main", runCommand);
    expect(r).toMatchObject({ ok: false, code: "branch" });
  });
});
