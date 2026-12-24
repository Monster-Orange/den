import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { coachToldLog, stillWaiting } from "../../../src/coach/told.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-told-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 3379: a note waits until the agent starts and reads it", () => {
  it("waits until its line lands, then stays sent", () => {
    const log = coachToldLog(() => dir);
    log.mark("polling:a", "2026-12-23T11:30:00Z");
    log.wait("polling:a", "line-1");
    expect([...stillWaiting(log, () => false)]).toEqual(["polling:a"]);
    expect([...stillWaiting(log, (l) => l === "line-1")]).toEqual([]);
    expect([...stillWaiting(log, () => false)]).toEqual([]);
    expect(log.read()).toEqual({ "polling:a": "2026-12-23T11:30:00Z" });
  });

  it("a finding that closes forgets its wait", () => {
    const log = coachToldLog(() => dir);
    log.mark("polling:a", "x");
    log.wait("polling:a", "line-1");
    log.keep(new Set());
    expect(log.waiting()).toEqual({});
  });
});
