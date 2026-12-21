import { describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  describeGroup,
  groupAlive,
  spawnServer,
  stopServer,
} from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";

const WRITER = `
process.on("SIGTERM", () => {});
const fs = require("fs");
const dir = process.argv[1];
let n = 0;
fs.writeFileSync(require("path").join(dir, "up"), "1");
setInterval(() => { for (let i = 0; i < 20; i++) fs.writeFileSync(require("path").join(dir, "w" + (n++ % 50)), String(n)); }, 1);
`;

describe("stopServer waits for the group it killed (issue 2893)", () => {
  it.each(Array.from({ length: 15 }, (_, i) => i))(
    "round %i: a child that ignores SIGTERM is gone, and its folder removable, when it returns",
    async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-stop-2893-"));
      try {
        const child = spawnServer(
          process.execPath,
          ["-e", WRITER, dir],
          { stdio: "ignore" },
          "stop-server-2893",
        );
        for (let i = 0; i < 200 && !fs.existsSync(path.join(dir, "up")); i++)
          await new Promise((r) => setTimeout(r, 10));
        expect(fs.existsSync(path.join(dir, "up"))).toBe(true);
        await stopServer(child, 100);
        expect(groupAlive(child.pid!)).toBe(false);
        fs.rmSync(dir, { recursive: true, force: false });
        expect(fs.existsSync(dir)).toBe(false);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
    20_000,
  );
});

describe("the teardown's removal and the error's words (issue 2893)", () => {
  it("describeGroup names the pid and the command of a live group", async () => {
    const child = spawnServer(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000); // describe-group-2893"],
      { stdio: "ignore" },
      "describe-group-2893",
    );
    try {
      const text = describeGroup(child.pid!);
      expect(text).toContain(String(child.pid));
      expect(text).toContain("describe-group-2893");
    } finally {
      await stopServer(child);
    }
  });

  it("closeBrowserSuite removes again while something still writes into the folder", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-late-"));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    let calls = 0;
    try {
      await closeBrowserSuite({
        after: () => {
          for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
          if (++calls < 4)
            fs.writeFileSync(path.join(dir, `late-${calls}`), "");
          fs.rmdirSync(dir);
        },
      });
      expect(calls).toBe(4);
      expect(fs.existsSync(dir)).toBe(false);
      expect(String(warn.mock.calls[0]?.[0])).toContain("late-1");
    } finally {
      warn.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("any other error from the removal is thrown at once", async () => {
    let calls = 0;
    await expect(
      closeBrowserSuite({
        after: () => {
          calls++;
          throw Object.assign(new Error("EACCES"), { code: "EACCES" });
        },
      }),
    ).rejects.toThrow("EACCES");
    expect(calls).toBe(1);
  });
});
