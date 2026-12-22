import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "@jest/globals";
import {
  RELEASE_STEP_CODES,
  STUCK_MSG_KEYS,
  checkStuck,
  type ReleaseStep,
} from "../../../src/coach/stuck.js";
import {
  checkCoachConfig,
  COACH_DEFAULTS,
} from "../../../src/coach/settings.js";
import { enCatalog, langCatalog } from "../server/helpers/en-catalog.js";
import { tempDirs } from "../../temp-dirs";

const makeTemp = tempDirs();

const MIN = 60_000;
const NOW = Date.parse("2026-12-04T12:00:00Z");

function step(over: Partial<ReleaseStep> = {}): ReleaseStep {
  return {
    code: "pr_unmerged",
    id: "2264",
    owner: "den-worker-2264",
    backup: "den-builder",
    since: NOW - 31 * MIN,
    line: "gh pr merge 2264 --auto --merge",
    ...over,
  };
}

function tmp(): string {
  return makeTemp("stuck-2264-");
}

type Added = {
  kind: string;
  subject: string;
  msg?: { key: string; vars: Record<string, string | number> };
};
function bell() {
  const items: Added[] = [];
  return {
    items,
    add: (n: Added) => {
      items.push(n);
      return null;
    },
  };
}

describe("issue 2264 criterion 1: the Coach knows the release-path steps", () => {
  it("names the six steps by code", () => {
    expect([...RELEASE_STEP_CODES]).toEqual([
      "pr_unmerged",
      "dev_tag_no_verdict",
      "bed_pass_no_promote",
      "promote_refused",
      "promote_no_npm",
      "agent_waiting",
    ]);
  });
  it("each step code can alert", () => {
    for (const code of RELEASE_STEP_CODES) {
      const s = bell();
      const r = checkStuck(
        tmp(),
        [step({ code })],
        { now: NOW, minutes: 30 },
        s,
      );
      expect([code, r.sent]).toEqual([code, 1]);
    }
  });
});

describe("issue 2264 criterion 2: one alert after stuck_minutes, with its parts", () => {
  it("stuck_minutes defaults to 30 and is a Setting", () => {
    expect(COACH_DEFAULTS.stuck_minutes).toBe(30);
    expect(checkCoachConfig({ stuck_minutes: 45 }).stuck_minutes).toBe(45);
    expect(() => checkCoachConfig({ stuck_minutes: 0 })).toThrow();
    expect(() => checkCoachConfig({ stuck_minutes: "x" })).toThrow();
  });
  it("a step moved less than stuck_minutes ago sends nothing", () => {
    const s = bell();
    const r = checkStuck(
      tmp(),
      [step({ since: NOW - 29 * MIN })],
      { now: NOW, minutes: 30 },
      s,
    );
    expect(r.sent).toBe(0);
    expect(s.items).toHaveLength(0);
  });
  it("the alert carries step, owner, minutes, line, backup and a question", () => {
    const s = bell();
    checkStuck(tmp(), [step()], { now: NOW, minutes: 30 }, s);
    expect(s.items).toHaveLength(1);
    expect(s.items[0].kind).toBe("waiting");
    expect(s.items[0].msg).toEqual({
      key: STUCK_MSG_KEYS.pr_unmerged,
      vars: {
        id: "2264",
        owner: "den-worker-2264",
        minutes: 31,
        line: "gh pr merge 2264 --auto --merge",
        backup: "den-builder",
      },
    });
  });
});

describe("issue 2264 criterion 3: one alert per step per stall", () => {
  it("does not repeat while the step stays stuck, even across runs", () => {
    const dir = tmp();
    const s = bell();
    const o = { now: NOW, minutes: 30 };
    checkStuck(dir, [step()], o, s);
    checkStuck(dir, [step()], { ...o, now: NOW + 10 * MIN }, s);
    expect(s.items).toHaveLength(1);
  });
  it("alerts again once the step moves and stalls again", () => {
    const dir = tmp();
    const s = bell();
    checkStuck(dir, [step()], { now: NOW, minutes: 30 }, s);
    const later = NOW + 3 * 60 * MIN;
    checkStuck(
      dir,
      [step({ since: later - 5 * MIN })],
      { now: later, minutes: 30 },
      s,
    );
    expect(s.items).toHaveLength(1);
    const much = later + 40 * MIN;
    checkStuck(
      dir,
      [step({ since: later - 5 * MIN })],
      { now: much, minutes: 30 },
      s,
    );
    expect(s.items).toHaveLength(2);
  });
  it("a step that is gone is forgotten, so a later stall alerts", () => {
    const dir = tmp();
    const s = bell();
    checkStuck(dir, [step()], { now: NOW, minutes: 30 }, s);
    checkStuck(dir, [], { now: NOW + MIN, minutes: 30 }, s);
    checkStuck(dir, [step()], { now: NOW + 2 * MIN, minutes: 30 }, s);
    expect(s.items).toHaveLength(2);
  });
});

describe("issue 2264 criterion 5: words in en, es and ja", () => {
  it("the alert and its question have strings in every language", async () => {
    for (const cat of [
      await enCatalog(),
      await langCatalog("es"),
      await langCatalog("ja"),
    ]) {
      for (const c of RELEASE_STEP_CODES) {
        const w = cat[STUCK_MSG_KEYS[c]];
        for (const v of ["owner", "line", "backup", "minutes", "id"])
          expect([c, v, w.includes(`{${v}}`)]).toEqual([c, v, true]);
        expect([c, /[?？]/.test(w)]).toEqual([c, true]);
      }
    }
  });
  it("the Coach row names stuck_minutes", () => {
    const rows = fs.readFileSync(
      path.join(process.cwd(), "src/settings/ui/settings-rows-agents.js"),
      "utf-8",
    );
    expect(rows).toContain("coach.stuck_minutes");
  });
});
