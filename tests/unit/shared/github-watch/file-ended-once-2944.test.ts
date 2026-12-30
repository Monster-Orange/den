import { describe, expect, it } from "@jest/globals";
import { WatchFollowUps } from "../../../../src/github/watch/follow-up.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";

const MIN = 60_000;
const F = "/beds/auto/v1/verdict.md";

function setup() {
  let t = Date.parse("2030-01-01T12:00:00Z");
  const sent: Delivery[] = [];
  const f = new WatchFollowUps({
    get: async () => ({ status: 404, headers: {}, body: {} }),
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    watches: () => [],
    retellMinutes: () => 15,
    maxOpenHours: () => 24,
    now: () => t,
    stat: () => null,
  });
  const rounds = async (mins: number) => {
    for (let i = 0; i < mins; i++) {
      t += MIN;
      await f.tick();
    }
  };
  return { f, sent, rounds, jump: (ms: number) => (t += ms) };
}

describe("issue 2944: a file watch that reaches its limit is told once", () => {
  it("tells one watch once over several rounds", async () => {
    const s = setup();
    s.f.watchFile({ agent: "a", project: "p", file: F });
    s.jump(24 * 3600_000);
    await s.rounds(10);
    expect(s.sent).toHaveLength(1);
  });

  it("an agent asking again for a file it already watches keeps one watch", async () => {
    const s = setup();
    const ids = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const r = s.f.watchFile({ agent: "a", project: "p", file: F });
      if (r.ok) ids.add(r.watch.id);
      await s.rounds(1);
    }
    expect(ids.size).toBe(1);
    expect(s.f.list("a")).toHaveLength(1);
    s.jump(24 * 3600_000);
    await s.rounds(10);
    expect(s.sent).toHaveLength(1);
  });

  it("two agents watching one file each keep their own", async () => {
    const s = setup();
    s.f.watchFile({ agent: "a", project: "p", file: F });
    s.f.watchFile({ agent: "b", project: "p", file: F });
    expect(s.f.list("a")).toHaveLength(1);
    expect(s.f.list("b")).toHaveLength(1);
  });
});
