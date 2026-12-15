import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { coachUndo } from "../../../src/coach/undo.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";

const EDITED = "x-edited-x";
let dir = "";
let file = "";
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-undo-")));
  file = path.join(dir, "worker.md");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const record = (persona: string, allow: string[]) =>
  writeRecord(dir, {
    id: "worker",
    persona,
    runtime: "claude",
    workspace: "shop",
    cwd: dir,
    session: { backend: "den-pty", id: "s" },
    sessionName: "shop-worker",
    startedAt: "2026-11-22T00:00:00.000Z",
    allow,
  } as never);
const undo = () => coachUndo(dir, () => file);

describe("Coach Undo: the agent's own allow list", () => {
  it("gives the rules only to an agent that runs the persona that was changed", () => {
    record("other", ["ls"]);
    const start = undo().start("worker-persona", "shop");
    const done = undo().finish(start, "worker", ["gh pr"]);
    expect(readRecord(dir, "worker")?.allow).toEqual(["ls"]);
    expect(done.record).toBeUndefined();
  });

  it("takes back only the rules it added, never one the agent already had", () => {
    record("be-dev", ["ls", "gh pr"]);
    const start = undo().start("be-dev", "shop");
    const done = undo().finish(start, "worker", ["gh pr", "npm view"]);
    expect(readRecord(dir, "worker")?.allow).toEqual([
      "ls",
      "gh pr",
      "npm view",
    ]);
    expect(done.record).toEqual({ agent: "worker", added: ["npm view"] });
    expect(undo().run(done)).toBe(true);
    expect(readRecord(dir, "worker")?.allow).toEqual(["ls", "gh pr"]);
  });
});

describe("Coach Undo: the persona file", () => {
  it("puts back the text it had before", () => {
    fs.writeFileSync(file, "before");
    const start = undo().start("be-dev", "shop");
    fs.writeFileSync(file, "after");
    const done = undo().finish(start, "worker", []);
    expect(undo().run(done)).toBe(true);
    expect(fs.readFileSync(file, "utf-8")).toBe("before");
  });

  it("removes the copy it made when there was no file before", () => {
    const start = undo().start("be-dev", "shop");
    expect(start.before).toBeNull();
    fs.writeFileSync(file, "a copy");
    const done = undo().finish(start, "worker", []);
    expect(undo().run(done)).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("does nothing once the file changed since", () => {
    fs.writeFileSync(file, "before");
    const start = undo().start("be-dev", "shop");
    fs.writeFileSync(file, "after");
    const done = undo().finish(start, "worker", []);
    fs.writeFileSync(file, EDITED);
    expect(undo().stands(done)).toBe(false);
    expect(undo().run(done)).toBe(false);
    expect(fs.readFileSync(file, "utf-8")).toBe(EDITED);
  });
});
