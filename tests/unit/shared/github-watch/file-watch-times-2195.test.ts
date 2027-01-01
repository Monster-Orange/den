import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { WatchFollowUps } from "../../../../src/github/watch/follow-up.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";

const F = "/beds/auto/v1/verdict.md";
const T0 = Date.parse("2030-01-01T12:00:00Z");

let dir: string;
let files: Map<string, { mtimeMs: number; size: number }>;
let sent: Delivery[];
let hidden: boolean;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw2195-"));
  files = new Map();
  sent = [];
  hidden = false;
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const saved = () => path.join(dir, "follow-ups.json");

const followUps = () =>
  new WatchFollowUps({
    get: async () => ({ status: 404, headers: {}, body: {} }),
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    watches: () => [],
    retellMinutes: () => 15,
    maxOpenHours: () => 24,
    now: () => T0,
    file: saved(),
    stat: (p) => files.get(p) ?? null,
    readPath: (_agent, file) => (hidden ? null : file),
  });

const ask = (f: WatchFollowUps) =>
  f.watchFile({ agent: "a", project: "p", file: F });

describe("issue 2195: a file watch compares the file with how it was at the ask", () => {
  it("tells a file that appears, even with a time just before the ask", async () => {
    const f = followUps();
    ask(f);
    files.set(F, { mtimeMs: T0 - 1, size: 3 });
    await f.tick();
    expect(sent).toHaveLength(1);
  });

  it.each([
    ["time", { mtimeMs: T0 - 1, size: 3 }],
    ["size", { mtimeMs: T0 - 5000, size: 4 }],
  ])("tells a file already there once its %s changes", async (_, after) => {
    files.set(F, { mtimeMs: T0 - 5000, size: 3 });
    const f = followUps();
    ask(f);
    await f.tick();
    expect(sent).toHaveLength(0);
    files.set(F, after);
    await f.tick();
    expect(sent).toHaveLength(1);
  });

  it("does not tell an unchanged file, even one stamped at the ask", async () => {
    files.set(F, { mtimeMs: T0, size: 3 });
    const f = followUps();
    ask(f);
    await f.tick();
    expect(sent).toHaveLength(0);
    expect(f.list("a")[0].state).toBe("waiting");
  });

  it.each([
    ["was missing", null],
    ["was there", { mtimeMs: T0 - 5000, size: 3 }],
  ])("keeps what it saw across a restart: the file %s", async (_, before) => {
    if (before) files.set(F, before);
    ask(followUps());
    files.set(F, { mtimeMs: T0 - 1, size: 3 });
    await followUps().tick();
    expect(sent).toHaveLength(1);
  });

  it.each([
    [T0 - 1, 0],
    [T0, 1],
  ])(
    "a watch saved before the update keeps the old rule (time %d)",
    async (mtimeMs, told) => {
      fs.writeFileSync(
        saved(),
        JSON.stringify({
          files: [
            {
              id: "fw-old",
              agent: "a",
              project: "p",
              file: F,
              createdAt: T0,
            },
          ],
        }),
      );
      files.set(F, { mtimeMs, size: 3 });
      await followUps().tick();
      expect(sent).toHaveLength(told);
    },
  );

  it("saves nothing about a file the agent can't read, so it isn't news once readable", async () => {
    files.set(F, { mtimeMs: T0 - 5000, size: 3 });
    hidden = true;
    const f = followUps();
    ask(f);
    hidden = false;
    await f.tick();
    expect(sent).toHaveLength(0);
    expect(fs.readFileSync(saved(), "utf-8")).not.toContain("5000");
  });
});
