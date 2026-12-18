import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { savedWork } from "../../../src/agents/saved-work.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const rec = { id: "planner" } as AgentRecord;

function state(files: Record<string, string | null>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-saved-2619-"));
  dirs.push(dir);
  for (const [file, text] of Object.entries(files)) {
    const to = path.join(dir, file);
    if (text === null) fs.mkdirSync(to, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, text);
    }
  }
  return dir;
}

const BROKEN: [string, string, string | null][] = [
  ["handoff", "agent-files/planner/handoff.md", null],
  ["message", "hub/deliveries-seen.json", "{"],
  ["question", "notifications.json", "{"],
  ["watch (pull requests)", "github/watches.json", "{"],
  ["watch (follow-ups)", "github/follow-ups.json", "{"],
];

describe("issue 2619: a source Den can't read keeps the worker", () => {
  it.each(BROKEN)("%s unreadable: unreadable, nothing else", (_n, file, text) => {
    expect(savedWork(state({ [file]: text }), rec)).toEqual(["unreadable"]);
  });

  it("one broken source does not hide a readable one", () => {
    const dir = state({
      "hub/deliveries-seen.json": "{",
      "github/watches.json": JSON.stringify({
        watches: [{ agent: "planner", phase: "running" }],
      }),
    });
    expect(savedWork(dir, rec).sort()).toEqual(["unreadable", "watch"]);
  });

  it("nothing saved and nothing broken: no reasons", () => {
    expect(savedWork(state({}), rec)).toEqual([]);
  });
});
