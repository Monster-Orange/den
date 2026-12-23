/**
 * @jest-environment node
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { dockerCli } from "../../../src/projects/rehearsal/docker";

test("a character split across two chunks of output stays whole", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rehearsal-cli-"));
  fs.writeFileSync(
    path.join(dir, "docker"),
    `#!/bin/sh\nprintf '\\303'\nsleep 0.3\nprintf '\\251'\n`,
    { mode: 0o755 },
  );
  const before = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${before}`;
  try {
    expect((await dockerCli(["x"])).out).toBe("\u00e9");
  } finally {
    process.env.PATH = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
