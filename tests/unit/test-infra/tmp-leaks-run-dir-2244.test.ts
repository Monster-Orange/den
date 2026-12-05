import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import tmpLeaks from "../../tmp-leaks.cjs";

const base = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "lane-2244-")),
);
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

describe("issue 2244: a run's leftover check counts only the folders this run made", () => {
  const pid = 4242;
  const outside = fs.mkdtempSync(path.join(base, "den-acctc-"));
  const stale = path.join(base, `den-test-global-${pid}`);
  fs.mkdirSync(stale, { recursive: true });
  fs.writeFileSync(
    path.join(stale, "tmp-made-1.log"),
    `${outside}\ttests/unit/server/account-settings-contract.browser.test.ts\tmade\t0\n`,
  );
  fs.writeFileSync(path.join(stale, "sentinel-calls-1.log"), "op read\n");

  const dir = tmpLeaks.runDir(base, pid);

  it("a folder an earlier run with the same pid logged does not count, and stays", () => {
    expect(dir).toBe(stale);
    expect(tmpLeaks.leaksIn(dir).leaks).toEqual([]);
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(fs.existsSync(outside)).toBe(true);
  });

  it("a folder this run leaves still counts", () => {
    const mine = fs.mkdtempSync(path.join(base, "den-mine-"));
    tmpLeaks.record(
      path.join(dir, "tmp-made-2.log"),
      mine,
      "tests/unit/x.test.ts",
    );
    expect(tmpLeaks.leaksIn(dir).leaks).toEqual([
      { file: "tests/unit/x.test.ts", dirs: [mine] },
    ]);
  });

  it("setup removes the run folders of runs that have ended, and only those", () => {
    const root = fs.mkdtempSync(path.join(base, "root-"));
    for (const n of ["den-test-global-111", "den-test-global-222", "den-other"])
      fs.mkdirSync(path.join(root, n));
    expect(tmpLeaks.sweepRunDirs(root, (p: number) => p === 222)).toEqual([
      "den-test-global-111",
    ]);
    expect(fs.readdirSync(root).sort()).toEqual([
      "den-other",
      "den-test-global-222",
    ]);
  });
});
