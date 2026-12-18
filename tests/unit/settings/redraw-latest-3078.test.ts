import { describe, expect, it } from "@jest/globals";
import { latestRun } from "../../../src/settings/ui/redraw-latest.js";

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
}

describe("issue 3078: a redraw asked for during a redraw runs after it", () => {
  it("a request made while one runs gets its own run, which starts after the first ends", async () => {
    const first = gate();
    const seen: string[] = [];
    let n = 0;
    const run = latestRun(async () => {
      const mine = ++n;
      seen.push(`start${mine}`);
      if (mine === 1) await first.wait;
      seen.push(`end${mine}`);
    });
    const a = run();
    const b = run();
    const c = run();
    await Promise.resolve();
    expect(seen).toEqual(["start1"]);
    first.open();
    await Promise.all([a, b, c]);
    expect(seen).toEqual(["start1", "end1", "start2", "end2"]);
  });

  it("the exact order of the bug: a redraw reads the state, the state changes, a second request comes in; the drawn row ends on the new state", async () => {
    let state = "old";
    let drawn = "";
    const readDone = gate();
    let n = 0;
    const run = latestRun(async () => {
      const read = state;
      if (++n === 1) await readDone.wait;
      drawn = read;
    });
    const first = run();
    await Promise.resolve();
    state = "new";
    const second = run();
    readDone.open();
    await Promise.all([first, second]);
    expect(drawn).toBe("new");
    expect(n).toBe(2);
  });

  it("with no run going, a request runs at once, and again later runs again", async () => {
    let n = 0;
    const run = latestRun(async () => void n++);
    await run();
    await run();
    expect(n).toBe(2);
  });

  it("a run that throws does not block the next request", async () => {
    let n = 0;
    const run = latestRun(async () => {
      if (++n === 1) throw new Error("x");
    });
    await run().catch(() => undefined);
    await run();
    expect(n).toBe(2);
  });
});
