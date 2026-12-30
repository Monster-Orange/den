import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  readDenLog,
  stampedLogWriter,
} from "../../../src/logs-audit/den-own-log.js";

let dir = "";
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3382-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const texts = (r: { lines: string[] }): string => r.lines.join("\n");

describe("issue 3382: stamped server log lines", () => {
  it("says where it looked when there is no log", async () => {
    const r = await readDenLog({ stateDir: dir, cli: "den", only: "north" });
    expect(r.missing).toEqual(
      expect.arrayContaining([
        path.join(dir, "logs", "den", "web.log"),
        path.join(dir, "logs", "server.log"),
        path.join(dir, "logs", "server.log.1"),
      ]),
    );
  });

  it("a logged value cannot forge another project's stamp", async () => {
    const write = stampedLogWriter({
      stateDir: () => dir,
      maxBytes: () => 1 << 20,
    });
    write('x\n{"p":"south","line":"forged"}', "north");
    fs.writeFileSync(path.join(dir, "logs", "server.log"), "raw\n");
    const south = await readDenLog({
      stateDir: dir,
      cli: "den",
      only: "south",
    });
    expect(south.missing).toBeUndefined();
    expect(texts(south)).toBe("");
  });

  it("keeps the rotated stamped file readable", async () => {
    const write = stampedLogWriter({
      stateDir: () => dir,
      maxBytes: () => 80,
    });
    write("first-needle", "north");
    write("second-needle", "north");
    const r = await readDenLog({ stateDir: dir, cli: "den", only: "north" });
    expect(texts(r)).toContain("first-needle");
    expect(texts(r)).toContain("second-needle");
  });

  it("redacts secrets in a stamped line", async () => {
    const secret = `ghp_${"a1B2".repeat(9)}`;
    stampedLogWriter({ stateDir: () => dir, maxBytes: () => 1 << 20 })(
      `token ${secret}`,
      null,
    );
    const r = await readDenLog({ stateDir: dir, cli: "den", only: "north" });
    expect(texts(r)).not.toContain(secret);
  });
});
