import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { whereRows, type WhereDeps } from "../../../src/doctor/doctor-where.js";
import {
  nodePathRow,
  readPlistNode,
} from "../../../src/doctor/doctor-node-path.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const dir = () => {
  const d = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-2984d-")),
  );
  tmps.push(d);
  return d;
};
const file = (p: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, "#!/bin/sh\n", { mode: 0o755 });
  return p;
};

describe("the doctor row for a versioned or missing node (issue 2984)", () => {
  it("a login item that runs a Cellar path is flagged as versioned, with the fix", () => {
    const root = dir();
    const cellar = file(
      path.join(root, "homebrew/Cellar/node/26.12.0/bin/node"),
    );
    const row = nodePathRow(
      { server: cellar, jobs: [{ name: "web job", node: cellar }] },
      "den",
    );
    expect(row).toMatchObject({ status: "warn", code: "node_path_versioned" });
    expect(row?.detail).toContain("den service install");
  });

  it("a login item, session host or server whose node binary is gone is flagged as gone", () => {
    const root = dir();
    const gone = path.join(root, "homebrew/Cellar/node/26.12.0/bin/node");
    expect(
      nodePathRow(
        { server: process.execPath, jobs: [{ name: "host job", node: gone }] },
        "den",
      ),
    ).toMatchObject({ status: "warn", code: "node_path_gone" });
    expect(
      nodePathRow({ server: process.execPath, host: gone, jobs: [] }, "den"),
    ).toMatchObject({ status: "warn", code: "node_path_gone" });
  });

  it("stable paths are fine", () => {
    const root = dir();
    const opt = file(path.join(root, "homebrew/opt/node/bin/node"));
    expect(
      nodePathRow(
        { server: opt, host: opt, jobs: [{ name: "web job", node: opt }] },
        "den",
      ),
    ).toMatchObject({ status: "ok", code: "node_path_stable" });
  });

  it("reads the node a login item's plist runs", () => {
    const root = dir();
    const plist = path.join(root, "a.plist");
    fs.writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>x</string><key>ProgramArguments</key><array><string>/opt/homebrew/Cellar/node/26.12.0/bin/node</string><string>--import</string></array></dict></plist>`,
    );
    expect(readPlistNode(plist)).toBe(
      "/opt/homebrew/Cellar/node/26.12.0/bin/node",
    );
    expect(readPlistNode(path.join(root, "missing.plist"))).toBeNull();
  });

  it("is a row of the where report on macOS, and absent elsewhere", async () => {
    const root = dir();
    const cellar = file(
      path.join(root, "homebrew/Cellar/node/26.12.0/bin/node"),
    );
    const base: WhereDeps = {
      cli: "den",
      platform: "darwin",
      server: async () => ({ launchd: null, node: cellar }),
      host: async () => null,
      service: () => null,
    };
    const rows = await whereRows(base);
    expect(rows.find((r) => r.what === "node")).toMatchObject({
      code: "node_path_versioned",
    });
    expect(await whereRows({ ...base, platform: "linux" })).toEqual([]);
  });
});
