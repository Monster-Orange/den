import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  lastFetched,
  unpushedScan,
} from "../../../src/projects/unpushed-work.js";
import { makeRepo, removeRemotes } from "./helpers/real-repos.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2908-"));
afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  removeRemotes();
});

describe("the scan leaves the server free to answer (issue 2908)", () => {
  it("lets other work run while it checks several repos", async () => {
    const dir = path.join(tmp, "many");
    for (let i = 0; i < 6; i++) makeRepo(dir, `r${i}`, "pushed");
    let ticks = 0;
    const timer = setInterval(() => ticks++, 2);
    const scan = await unpushedScan(dir);
    clearInterval(timer);
    expect(scan.work).toEqual([]);
    expect(ticks).toBeGreaterThanOrEqual(3);
  });
});

describe("a fetch of one other ref is not a fetch of the repo (issue 2908)", () => {
  const old = 1_700_000_000;
  const cloned = () => {
    const dir = makeRepo(path.join(tmp, `f${Math.random()}`), "repo", "pushed");
    const z = "0".repeat(40);
    const logs = path.join(dir, ".git", "logs", "refs", "remotes", "origin");
    fs.writeFileSync(
      path.join(logs, "HEAD"),
      `${z} ${z} T <t@e.invalid> ${old} +0000\tclone: from x\n`,
    );
    fs.rmSync(path.join(logs, "main"), { force: true });
    return dir;
  };
  const fetchHead = (dir: string, text: string) => {
    const f = path.join(dir, ".git", "FETCH_HEAD");
    fs.writeFileSync(f, text);
    fs.utimesSync(f, old + 3600, old + 3600);
  };
  const z = "0".repeat(40);

  it("ignores a FETCH_HEAD that holds only a pull request's head", async () => {
    const dir = cloned();
    fetchHead(dir, `${z}\t\t'refs/pull/7/head' of x\n`);
    expect(await lastFetched(dir)).toBe(old * 1000);
  });

  it("still uses a FETCH_HEAD that lists the branches", async () => {
    const dir = cloned();
    fetchHead(
      dir,
      `${z}\t\tbranch 'main' of x\n${z}\tnot-for-merge\tbranch 'side' of x\n`,
    );
    expect(await lastFetched(dir)).toBe((old + 3600) * 1000);
  });
});
