import { describe, expect, it } from "@jest/globals";
import { EventEmitter } from "events";
import { guardUpExit } from "../../../src/startup/cli/up-exit-guard.js";

class FakeProcess extends EventEmitter {
  exitCode?: number | string | null;
}

describe("up never ends silently with success before it started what it was asked to (issue 2777)", () => {
  it("turns an exit with code 0 into a failure and says so", () => {
    const proc = new FakeProcess();
    const said: string[] = [];
    guardUpExit("cell", proc, (l) => said.push(l));
    proc.emit("exit", 0);
    expect(proc.exitCode).toBe(1);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("cell");
  });

  it("leaves an exit that already failed alone", () => {
    const proc = new FakeProcess();
    const said: string[] = [];
    guardUpExit("cell", proc, (l) => said.push(l));
    proc.exitCode = 3;
    proc.emit("exit", 3);
    expect([proc.exitCode, said]).toEqual([3, []]);
  });

  it("does nothing once it has been disarmed", () => {
    const proc = new FakeProcess();
    const said: string[] = [];
    const disarm = guardUpExit("cell", proc, (l) => said.push(l));
    disarm();
    proc.emit("exit", 0);
    expect([proc.exitCode, said]).toEqual([undefined, []]);
  });
});
