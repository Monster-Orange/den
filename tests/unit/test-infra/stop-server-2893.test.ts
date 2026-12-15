/**
 * Issue 2893: `stopServer` returns only when the server's process group is
 * gone. A child that ignores SIGTERM, and keeps writing into a folder, is
 * SIGKILLed after the grace; the folder must be quiet and removable the
 * moment `stopServer` returns.
 */
import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { groupAlive, spawnServer, stopServer } from "../../child-servers.js";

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
