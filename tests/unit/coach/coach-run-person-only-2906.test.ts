import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";
import { coachRunsDir, readCoachReport } from "../../../src/coach/store.js";
import { cmdCoach } from "../../../src/coach/coach-command.js";
import { COACH_PERSON_ONLY } from "../../../src/coach/person-only.js";

const NOW = Date.parse("2026-11-22T12:00:00.000Z");
const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-person-"));
  tmp.push(d);
  return d;
};
const rec = (id: string): AgentRecord =>
  ({
    id,
    workspace: "shop",
    persona: "builder",
    runtime: "den-claude",
    cwd: "/tmp/shop",
    session: { backend: "den-pty", id: `s-${id}` },
    sessionName: `shop-${id}`,
    startedAt: "2026-11-01T00:00:00.000Z",
  }) as AgentRecord;

async function coach(args: string[], st: string, agent: boolean) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await cmdCoach(args, {
    stateDir: () => st,
    now: () => NOW,
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    settings: () => ({ ...COACH_DEFAULTS, enabled: true }),
    source: () => undefined,
    rotateAfter: () => 3,
    agent: () => agent,
  });
  return { code, out, err };
}

describe("coach run is a person's (issue 2906)", () => {
  it("an agent's run is refused with the page's reason, and writes no report", async () => {
    const st = state();
    writeRecord(st, rec("builder"));
    const r = await coach(["run"], st, true);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([COACH_PERSON_ONLY.error]);
    expect(r.out).toEqual([]);
    expect(fs.existsSync(coachRunsDir(st))).toBe(false);
    expect(readCoachReport(st)).toBeNull();
  });

  it("the refusal comes before the Coach-is-off check", async () => {
    const st = state();
    const out: string[] = [];
    const err: string[] = [];
    const code = await cmdCoach(["run"], {
      stateDir: () => st,
      out: (l) => out.push(l),
      err: (l) => err.push(l),
      settings: () => ({ ...COACH_DEFAULTS, enabled: false }),
      agent: () => true,
    });
    expect(code).toBe(1);
    expect(err).toEqual([COACH_PERSON_ONLY.error]);
  });

  it("a person's run still writes a report", async () => {
    const st = state();
    writeRecord(st, rec("builder"));
    const r = await coach(["run"], st, false);
    expect(r.code).toBe(0);
    expect(readCoachReport(st)?.agents.map((a) => a.agent)).toEqual([
      "builder",
    ]);
  });

  it("coach show stays open to an agent", async () => {
    const st = state();
    writeRecord(st, rec("builder"));
    await coach(["run"], st, false);
    const r = await coach(["show"], st, true);
    expect(r.code).toBe(0);
    expect(r.err).toEqual([]);
    expect(r.out.length).toBeGreaterThan(0);
  });
});
