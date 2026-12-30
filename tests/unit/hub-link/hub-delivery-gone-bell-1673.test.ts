import fs from "node:fs";
import path from "node:path";
import {
  goneBell,
  goneKeepDays,
  GoneList,
} from "../../../src/hub-link/hub-delivery-gone";

const KEYS = [
  "bell.m.deliveryGone.agent_removed",
  "bell.m.deliveryGone.no_agent",
  "bell.m.deliveryGone.cannot_resume",
];

type Added = {
  subject: string;
  scope: string;
  msg: { key: string; vars: Record<string, unknown> };
};

const bell = (why: "agent_removed" | "no_agent", workspace?: string) => {
  const added: Added[] = [];
  goneBell("ag-1", 2, why, {
    store: {
      add: (n: unknown) => added.push(n as Added),
      withdraw: () => undefined,
    } as never,
    recOf: () =>
      workspace
        ? ({ id: "ag-1", workspace, displayName: "Ada" } as never)
        : null,
  });
  return added;
};

describe("issue 1673: the Not delivered notice", () => {
  it("names the agent, the count and the reason, in the agent's project", () => {
    expect(bell("agent_removed", "web")).toMatchObject([
      {
        subject: "record:delivery-gone:ag-1",
        scope: "workspace/web",
        msg: { key: KEYS[0], vars: { name: "Ada", n: 2 } },
      },
    ]);
  });

  it("still rings for an agent with no record left, under Den", () => {
    expect(bell("no_agent")).toMatchObject([
      { scope: "den", msg: { key: KEYS[1], vars: { name: "ag-1", n: 2 } } },
    ]);
  });

  it.each([
    "src/ui/server/public/i18n/en.js",
    "src/ui/server/public/i18n/es.js",
    "src/ui/server/public/i18n/ja.js",
  ])("%s has both reasons", (file) => {
    const text = fs.readFileSync(
      path.join(__dirname, "../../..", file),
      "utf-8",
    );
    for (const k of KEYS) expect(text).toContain(`"${k}":`);
  });
});

describe("issue 1673: hub.delivery_gone_keep_days", () => {
  const days = (v?: unknown) =>
    goneKeepDays({}, { hub: { delivery_gone_keep_days: v } });

  it("is 30 days by default, and 0 keeps them", () => {
    expect(days()).toBe(30);
    expect(days(0)).toBe(0);
  });

  it("refuses anything else, naming the key", () => {
    expect(() => days(-1)).toThrow(/hub\.delivery_gone_keep_days/);
  });
});

describe("issue 2886: the bell for an agent that can't be resumed", () => {
  const ring = (projectSet: boolean) => {
    const added: (Added & { link: string })[] = [];
    goneBell("ag-1", 2, "cannot_resume", {
      store: {
        add: (n: unknown) => added.push(n as Added & { link: string }),
      } as never,
      recOf: () =>
        ({ id: "ag-1", workspace: "web", runtime: "den-claude" }) as never,
      projectSet: () => projectSet,
    });
    return added[0]!.link;
  };

  it("opens the runtime's setting", () => {
    expect(ring(false)).toBe("/settings?runtime=den-claude#agents.runtimes");
  });

  it("opens the project's setting when the project sets the runtime", () => {
    expect(ring(true)).toBe(
      "/settings?runtime=den-claude&project=web#agents.runtimes",
    );
  });
});

describe("issue 2886: the bell when the runtime's name is unknown", () => {
  it("uses the wording without a name", () => {
    const added: Added[] = [];
    goneBell("ag-1", 1, "cannot_resume", {
      store: { add: (n: unknown) => added.push(n as Added) } as never,
      recOf: () =>
        ({ id: "ag-1", workspace: "web", runtime: "no-such" }) as never,
    });
    expect(added[0]!.msg.key).toBe("bell.m.deliveryGone.cannot_resume_unknown");
  });
});

describe("issue 2886: reading the saved list", () => {
  it("skips a reason it doesn't know", () => {
    const list = new GoneList(async () => "ok" as const);
    const saved = (why: string, id: string) => ({ id, why, at: 1 });
    list.restore(
      [saved("cannot_resume", "d1"), saved("no_such_reason", "d2")],
      (r) => ({ id: (r as { id: string }).id, thread: {} }) as never,
    );
    expect(list.list().map((g) => g.id)).toEqual(["d1"]);
  });
});
