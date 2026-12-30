import { describe, expect, it, jest } from "@jest/globals";
import type { Worker } from "worker_threads";

const START_MS = 300;
const made: Worker[] = [];
let refuseWorker = false;

jest.mock("child_process", () => {
  const real =
    jest.requireActual<typeof import("child_process")>("child_process");
  return {
    ...real,
    execFile: (...a: Parameters<typeof real.execFile>) => {
      const until = Date.now() + 300;
      while (Date.now() < until);
      return real.execFile(...a);
    },
  };
});

jest.mock("worker_threads", () => {
  const real =
    jest.requireActual<typeof import("worker_threads")>("worker_threads");
  return {
    ...real,
    Worker: class extends real.Worker {
      constructor(...a: ConstructorParameters<typeof real.Worker>) {
        if (refuseWorker) throw new Error("no threads");
        super(...a);
        made.push(this);
      }
    },
  };
});

import {
  loopbackPeerFind,
  runAsync,
  runAsyncStrict,
} from "../../../src/sign-in/peer-process.js";
import { LookupTimeoutError } from "../../../src/shared/proc-lookup.js";

const SH = "/bin/sh";

async function blockedWhileStarting<T>(start: () => Promise<T>) {
  const at = Date.now();
  const answer = start();
  const blocked = Date.now() - at;
  await answer.catch(() => undefined);
  return blocked;
}

describe("starting the peer lookup leaves the event loop free (#3469)", () => {
  it.each([
    ["strict", () => runAsyncStrict("/bin/echo", ["x"])],
    ["plain", () => runAsync("/bin/echo", ["x"])],
    ["darwin find", () => loopbackPeerFind(4242, 4243, { platform: "darwin" })],
  ])("%s", async (_name, start) => {
    expect(await blockedWhileStarting<unknown>(start)).toBeLessThan(
      START_MS / 2,
    );
  });

  it("gives the same output, also for a command that exits non-zero", async () => {
    expect(await runAsyncStrict("/bin/echo", ["a", "b"])).toBe("a b\n");
    expect(await runAsync("/bin/echo", ["a"])).toBe("a\n");
    expect(await runAsyncStrict(SH, ["-c", "echo part; exit 1"])).toBe(
      "part\n",
    );
    expect(await runAsync(SH, ["-c", "echo part; exit 1"])).toBe("");
  });

  it("keeps the failed and timed-out answers", async () => {
    await expect(runAsyncStrict("/no/such/bin", [])).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await runAsync("/no/such/bin", [])).toBe("");
    await expect(
      runAsyncStrict("/bin/sleep", ["5"], [50, 50]),
    ).rejects.toBeInstanceOf(LookupTimeoutError);
    expect(await runAsync("/bin/sleep", ["5"], [50])).toBe("");
  });

  it("fails a lookup whose thread dies, then starts a new one", async () => {
    await runAsyncStrict("/bin/echo", ["x"]);
    const waiting = runAsyncStrict("/bin/sleep", ["1"], [5000]);
    const failed = expect(waiting).rejects.toBeInstanceOf(Error);
    await made[made.length - 1].terminate();
    await failed;
    expect(await runAsyncStrict("/bin/echo", ["y"])).toBe("y\n");
  });

  it("fails the lookup when no thread can start", async () => {
    await made[made.length - 1].terminate();
    refuseWorker = true;
    await expect(runAsyncStrict("/bin/echo", ["x"])).rejects.toBeInstanceOf(
      Error,
    );
    refuseWorker = false;
    expect(await runAsyncStrict("/bin/echo", ["z"])).toBe("z\n");
  });
});
