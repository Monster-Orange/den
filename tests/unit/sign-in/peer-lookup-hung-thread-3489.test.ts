import { describe, expect, it, jest } from "@jest/globals";
import type { Worker } from "worker_threads";

const made: Worker[] = [];
let mute = false;

jest.mock("worker_threads", () => {
  const real =
    jest.requireActual<typeof import("worker_threads")>("worker_threads");
  return {
    ...real,
    Worker: class extends real.Worker {
      constructor(...a: ConstructorParameters<typeof real.Worker>) {
        super(mute ? "setInterval(() => {}, 1000)" : a[0], a[1]);
        made.push(this);
      }
    },
  };
});

import {
  loopbackPeerFind,
  runAsyncStrict,
} from "../../../src/sign-in/peer-process.js";
import { LookupTimeoutError } from "../../../src/shared/proc-lookup.js";

const HUNG_MS = 100;
const echo = (ms = 500) => runAsyncStrict("/bin/echo", ["x"], [ms]);
const settled = (p: Promise<unknown>) =>
  Promise.race([
    p.then(
      () => "answered",
      (e: unknown) => (e instanceof LookupTimeoutError ? "timeout" : "failed"),
    ),
    new Promise((r) => setTimeout(() => r("still waiting"), 8000).unref()),
  ]);
const endThread = () => made[made.length - 1]?.terminate();

describe("a lookup thread that stops answering (#3489)", () => {
  it("is ended: every waiting lookup fails and the next one is answered", async () => {
    mute = true;
    const first = settled(echo(HUNG_MS));
    const other = settled(runAsyncStrict("/bin/echo", ["y"], [60_000]));
    expect(await first).toBe("failed");
    expect(await other).toBe("failed");
    const hung = made.length;
    mute = false;
    expect(await echo()).toBe("x\n");
    expect(made.length).toBe(hung + 1);
  }, 30_000);

  it("gives the caller lookup the 'failed' miss", async () => {
    await endThread();
    mute = true;
    process.env.DEN_LOOKUP_TIMEOUTS_MS = "100";
    const found = loopbackPeerFind(4242, 4243, { platform: "darwin" });
    expect(await settled(found)).toBe("answered");
    expect(await found).toEqual({ miss: "failed" });
    delete process.env.DEN_LOOKUP_TIMEOUTS_MS;
    mute = false;
    await endThread();
  }, 30_000);

  it("keeps a thread whose lookups were answered", async () => {
    await echo();
    const threads = made.length;
    await new Promise((r) => setTimeout(r, 4000));
    await echo();
    expect(made.length).toBe(threads);
  }, 30_000);

  it("keeps an answer that waited while the server itself was busy", async () => {
    await echo();
    await new Promise((r) => setImmediate(r));
    const answer = echo();
    const until = Date.now() + 4000;
    while (Date.now() < until);
    expect(await answer).toBe("x\n");
  }, 30_000);
});
