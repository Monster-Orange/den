import fs from "node:fs";
import path from "node:path";
import { goneBell } from "../../../src/hub-link/hub-delivery-service";
import { readHubConfig } from "../../../src/hub-link/hub";

const KEYS = [
  "bell.m.deliveryGone.agent_removed",
  "bell.m.deliveryGone.no_agent",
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
    "src/page-frame/ui/shell.js",
    "src/ui/server/public/i18n/es.js",
    "src/ui/server/public/i18n/ja.js",
  ])("%s has both reasons, with and without the singular", (file) => {
    const text = fs.readFileSync(
      path.join(__dirname, "../../..", file),
      "utf-8",
    );
    for (const k of KEYS) expect(text).toContain(`"${k}":`);
    if (!file.endsWith("ja.js"))
      for (const k of KEYS) expect(text).toContain(`"${k}.one":`);
  });
});

describe("issue 1673: hub.delivery_gone_keep_days", () => {
  const cfg = (v?: unknown) =>
    readHubConfig(
      {
        hub: {
          url: "https://hub.example.test",
          ...(v === undefined ? {} : { delivery_gone_keep_days: v }),
        },
      } as never,
      {},
      () => ({}) as never,
    );

  it("is 30 days by default, and 0 keeps them", () => {
    expect(cfg()?.deliveryGoneKeepDays).toBe(30);
    expect(cfg(0)?.deliveryGoneKeepDays).toBe(0);
  });

  it("refuses anything else, naming the key", () => {
    expect(() => cfg(-1)).toThrow(/hub\.delivery_gone_keep_days/);
  });
});
