import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-ps-buffer-"));
const ROWS = 30_000;
const LONG = "x".repeat(60);

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("hostProbe.processes on a machine whose ps prints more than 1 MiB", () => {
  it("reads every row, the last one too", async () => {
    const ps = path.join(dir, "ps");
    fs.writeFileSync(
      ps,
      `#!/bin/sh\nawk 'BEGIN { for (i = 1; i <= ${ROWS}; i++) printf "%d %d S Thu Nov  5 10:00:00 2026 /usr/bin/svc ${LONG} %d\\n", i + 100, i + 100, i }'\n`,
    );
    fs.chmodSync(ps, 0o755);
    const saved = process.env.PATH;
    process.env.PATH = `${dir}${path.delimiter}${saved ?? ""}`;
    try {
      const { hostProbe } =
        await import("../../../src/shared/process/legacy-adopt.js");
      const rows = hostProbe.processes();
      expect(rows).toHaveLength(ROWS);
      expect(rows[rows.length - 1]).toEqual({
        pid: ROWS + 100,
        pgid: ROWS + 100,
        lstart: "Thu Nov 5 10:00:00 2026",
        command: `/usr/bin/svc ${LONG} ${ROWS}`,
      });
    } finally {
      process.env.PATH = saved;
    }
  });
});
