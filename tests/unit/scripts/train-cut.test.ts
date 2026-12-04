import { beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(__dirname, "../../..");

interface Fake {
  commits: string[];
  green: Set<string>;
  hasMain: Set<string>;
  tags: Record<string, string>;
  version: string;
  bodies: Record<string, string>;
  calls: string[][];
  alerts: { step: string; code: string }[];
  failOn?: string;
  out: string[];
}

let fake: Fake;
let lock: string;

const train = async (opts: { dryRun?: boolean } = {}) => {
  const js = `
    const { runTrain } = await import("./scripts/train-cut.mjs");
    const { makeDeps } = await import("./tests/unit/scripts/train-cut-world.mjs");
    const f = ${JSON.stringify({ ...fake, green: [...fake.green], hasMain: [...fake.hasMain], lock })};
    const d = makeDeps(f);
    const result = await runTrain({ ...d, dryRun: ${!!opts.dryRun} });
    console.log(JSON.stringify({ result, calls: f.calls, alerts: f.alerts, out: f.out }));`;
  const r = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: ROOT,
      encoding: "utf8",
    }),
  );
  fake.calls = r.calls;
  fake.alerts = r.alerts;
  fake.out = r.out;
  return r.result;
};

const mutated = () =>
  fake.calls.filter(
    (c) =>
      (c.includes("tag") && c.includes("-s")) ||
      c[0] === "push" ||
      c[0] === "fetch",
  );

beforeEach(() => {
  lock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "train-")), "lock");
  fake = {
    commits: ["c3", "c2", "c1"],
    green: new Set(["c3", "c2", "c1"]),
    hasMain: new Set(["c3", "c2", "c1"]),
    tags: { "v0.4.99-dev.1": "c1" },
    version: "0.4.99",
    bodies: { c3: "Fixes #30", c2: "Closes #20\nFixes #30" },
    calls: [],
    alerts: [],
    out: [],
  };
});

describe("train-cut: cutting", () => {
  it("tags the newest green commit that contains main, with the items line", async () => {
    fake.green.delete("c3");
    const r = await train();
    expect(r).toMatchObject({
      code: "cut",
      sha: "c2",
      tag: "v0.4.99-dev.2",
      items: [20, 30],
    });
    const t = fake.calls.find((c) => c.includes("-s"))!;
    expect(t).toContain("v0.4.99-dev.2");
    expect(t).toContain("c2");
    expect(t.join(" ")).toContain("gpg.format=ssh");
    expect(t.join(" ")).toContain("user.signingkey=/k");
    expect(t.join(" ")).toContain("items: 20, 30");
    expect(
      fake.calls.some((c) => c[0] === "push" && c.includes("v0.4.99-dev.2")),
    ).toBe(true);
  });

  it("skips a green commit that lacks main", async () => {
    fake.hasMain.delete("c3");
    expect((await train()).sha).toBe("c2");
  });

  it("starts at dev.1 when the version has no dev tag", async () => {
    fake.tags = {};
    expect((await train()).tag).toBe("v0.4.99-dev.1");
  });

  it("counts the next n past dev.9", async () => {
    fake.tags = { "v0.4.99-dev.9": "c1", "v0.4.99-dev.10": "c1" };
    expect((await train()).tag).toBe("v0.4.99-dev.11");
  });
});

describe("train-cut: nothing to cut", () => {
  it("says nothing-new when the newest green is already tagged", async () => {
    fake.tags = { "v0.4.99-dev.1": "c3" };
    const r = await train();
    expect(r.code).toBe("nothing-new");
    expect(mutated().filter((c) => c[0] !== "fetch")).toEqual([]);
  });

  it("says no-green-tip when no commit is green with main", async () => {
    fake.green.clear();
    expect((await train()).code).toBe("no-green-tip");
  });

  it("says no-items when the new commits name no issue", async () => {
    fake.bodies = {};
    expect((await train()).code).toBe("no-items");
  });
});

describe("train-cut: dry run", () => {
  it("prints the commit and tag and changes nothing", async () => {
    const r = await train({ dryRun: true });
    expect(r).toMatchObject({
      code: "would-cut",
      sha: "c3",
      tag: "v0.4.99-dev.2",
    });
    expect(mutated()).toEqual([]);
    expect(fake.out.join("\n")).toContain("c3");
    expect(fake.out.join("\n")).toContain("v0.4.99-dev.2");
  });
});

describe("train-cut: failures and locking", () => {
  it("alerts naming the step when the push fails", async () => {
    fake.failOn = "push";
    const r = await train();
    expect(r.code).toBe("failed");
    expect(fake.alerts).toMatchObject([{ step: "push", code: "push-failed" }]);
  });

  it("alerts for the sign step", async () => {
    fake.failOn = "-c gpg.format=ssh";
    await train();
    expect(fake.alerts[0].step).toBe("sign");
  });

  it("alerts for the fetch step", async () => {
    fake.failOn = "fetch";
    await train();
    expect(fake.alerts[0].step).toBe("fetch");
  });

  it("does not run twice at once", async () => {
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
    const r = await train();
    expect(r.code).toBe("already-running");
    expect(fake.calls).toEqual([]);
  });

  it("takes back a lock whose process has gone", async () => {
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, "pid"), "999999999");
    expect((await train()).code).toBe("cut");
  });

  it("releases the lock after a run", async () => {
    await train();
    expect(fs.existsSync(lock)).toBe(false);
  });
});

describe("train-cut: the launchd job", () => {
  it("runs at 10:00 every day and never two at once", async () => {
    const p = execFileSync(
      process.execPath,
      ["scripts/train-cut.mjs", "plist"],
      {
        cwd: ROOT,
        encoding: "utf8",
      },
    );
    expect(p).toContain("<key>Hour</key><integer>10</integer>");
    expect(p).toContain("<key>Minute</key><integer>0</integer>");
    expect(p).not.toContain("StartInterval");
  });
});
