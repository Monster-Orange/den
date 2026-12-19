import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";

const DIRS = ["/g/install-0", "/g/install-1"];
const read = DIRS.map((d) => `Read(/${d}/**)`);
const bash = DIRS.map((d) => `Bash(*${d}/*)`);

function thirdRow(deny: string[]): { ok: boolean | null } {
  const js = `
    const g = await import("./gate/2567.mjs");
    const refused = g.refusedIn(${JSON.stringify(deny)}, ${JSON.stringify(DIRS)});
    const rows = g.expect([{ result: { count: ${DIRS.length}, refused } }]);
    process.stdout.write(JSON.stringify(rows[2]));
  `;
  const r = spawnSync("node", ["--input-type=module", "-e", js], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: process.cwd(),
    encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as { ok: boolean | null };
}

describe("gate 2567's refusal row (issue 2567)", () => {
  it("passes only when every install has both its Read and its Bash rule", () => {
    expect(thirdRow([...read, ...bash]).ok).toBe(true);
    expect(thirdRow(read).ok).toBe(false);
    expect(thirdRow([...read, bash[0]]).ok).toBe(false);
    expect(thirdRow(bash).ok).toBe(false);
  });
});
