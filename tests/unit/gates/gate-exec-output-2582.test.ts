import { describe, expect, it } from "@jest/globals";
import { realExec } from "../../../src/gate/cli/gate-exec.js";

describe("gate run can tell when its command last wrote (issue 2582)", () => {
  it("reports output, and still passes the exit code", async () => {
    let seen = 0;
    const r = realExec("/bin/sh", ["-c", "echo one; echo two >&2; exit 3"], {}, {
      onOutput: () => void seen++,
    });
    expect(await r.done).toBe(3);
    expect(seen).toBeGreaterThan(0);
  });
});
