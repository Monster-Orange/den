import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { mintActorToken } from "../../../src/sign-in/actor-token.js";
import {
  policyFor,
  readPolicySetting,
  writeTargets,
  type PolicySetting,
} from "../../../src/approvals/approval-policy.js";
import {
  createApprovalQueue,
  handleApprovalRoutes,
  type HeldActions,
} from "../../../src/approvals/approval-routes.js";
import {
  dontAskDeps,
  type PolicyAsk,
} from "../../../src/approvals/dont-ask.js";
import {
  judgeAsk,
  markSelfUpdate,
  noteDontAsk,
} from "../../../src/approvals/card-extras.js";
import { GATE_LIMITS, GATE_TEXT } from "../../../src/gate/store.js";
import { settingKind } from "../../../src/ui/cli/setting-change.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { recentActions } from "../../../src/logs-audit/audit.js";
import {
  setPrincipal,
  type GuardResult,
  type Principal,
} from "../../../src/sign-in/request-guard.js";
import {
  APPROVE_KEY_HEADER,
  approveKeyHash,
} from "../../../src/sign-in/web-session.js";

const AK = "k".repeat(43);
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-dontask-"));
let install: PolicySetting = {};
let project: PolicySetting | undefined;
let saveFails = false;
const ran: Record<string, unknown>[] = [];
const notes: string[] = [];

const held = (action: string) => ({
  check: (a: Record<string, unknown>) => ({
    ok: true as const,
    args: a,
    summary: `${action} ${String(a.name ?? "")}`,
    params: {},
    details: [],
    ...(a.outside === true ? { personOnly: true } : {}),
    ...(a.area ? { areas: [a.area] } : {}),
  }),
  run: async (a: Record<string, unknown>) => {
    ran.push(a);
    return { ok: true };
  },
});
const actions = {
  agent_create: held("agent_create"),
  approval_policy: held("approval_policy"),
  setting_change: {
    ...held("setting_change"),
    check: (a: Record<string, unknown>) => ({
      ...held("setting_change").check(a),
      category: "look" as const,
    }),
  },
} as unknown as HeldActions;
const queue = createApprovalQueue(actions, () => stateDir);

const policy = (
  action: string,
  workspace: string | undefined,
  widens: boolean,
  ask: PolicyAsk | undefined,
  over?: PolicySetting,
  own?: PolicySetting,
) =>
  policyFor(action, {
    widens,
    areas: ask?.areas,
    install: over ?? readPolicySetting(install),
    project: own ?? project,
    ...(ask?.category ? { setting: { category: ask.category } } : {}),
    targets: writeTargets(action, ask?.args ?? {}, workspace),
  });

const dontAsk = dontAskDeps({
  policy,
  read: (name) => (name ? project : install),
  write: (next, name) => {
    if (saveFails) throw new Error("disk full");
    if (name) project = next;
    else install = next;
  },
  note: (a, error) => notes.push(error ? `${a.action}: ${error}` : a.action),
});

let server: http.Server;
let base = "";

function principalFor(req: http.IncomingMessage): Principal {
  if (req.headers["x-test-agent"])
    return {
      kind: "agent",
      actor: "agent:asker",
      workspace: "north",
      grants: [],
      session: { name: "acme-north:asker" },
    } as Principal;
  return { kind: "person-browser", session: "s1" } as Principal;
}

beforeAll(async () => {
  mintActorToken(stateDir, {
    agentId: "asker",
    workspace: "north",
    sessionName: "acme-north:asker",
  });
  server = http.createServer((req, res) => {
    const p = principalFor(req);
    setPrincipal(req, p);
    const guard = {
      ok: true,
      principal: p,
      via: "loopback",
      beyond: false,
      session: { key: "s1", csrf: "c", approveKeyHash: approveKeyHash(AK) },
    } as unknown as Extract<GuardResult, { ok: true }>;
    void handleApprovalRoutes(
      req,
      res,
      new URL(req.url!, "http://x").pathname,
      guard,
      {
        queue,
        actions,
        enabled: () => true,
        changed: () => undefined,
        policy,
        dontAsk,
      },
    ).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end();
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "localhost", r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(stateDir, { recursive: true, force: true });
});
beforeEach(() => {
  for (const a of queue.pending()) void queue.decide(a.id, "deny", "s1");
  install = { policy: "ask" };
  project = undefined;
  saveFails = false;
  ran.length = 0;
  notes.length = 0;
});

interface View {
  id: string;
  state: string;
  choices?: string[];
  why?: { code: string; area?: string; project?: string };
  askedBecause?: string;
  dontAsk?: { kind: string; ok: boolean; error?: string };
}

const post = async (url: string, body: unknown, agent: boolean) => {
  const r = await fetch(`${base}${url}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(agent ? { "x-test-agent": "1" } : { [APPROVE_KEY_HEADER]: AK }),
    },
    body: JSON.stringify(body),
  });
  return (await r.json()) as View;
};
const ask = (
  args: Record<string, unknown> = {},
  o: { action?: string; anyway?: boolean } = {},
) =>
  post(
    "/api/approvals",
    {
      action: o.action ?? "agent_create",
      args,
      ...(o.anyway ? { ask: true, note: "a look first" } : {}),
    },
    true,
  );
const decide = (id: string, decision: "allow" | "deny", again = true) =>
  post(
    `/api/approvals/${id}/decide`,
    { decision, ...(again ? { choices: { dont_ask: true } } : {}) },
    false,
  );
const trail = () =>
  recentActions()
    .map((e) => `${e.verb} ${e.detail}`)
    .join("\n");

describe("issue 3131: don't ask again for a kind of write", () => {
  it("a plain ask offers the choice", async () => {
    const a = await ask();
    expect(a.state).toBe("pending");
    expect(a.choices).toEqual(["dont_ask"]);
  });

  it("choosing it allows, saves auto, and the next one runs unasked", async () => {
    const first = await ask({ name: "one" });
    const done = await decide(first.id, "allow");
    expect(done.state).toBe("done");
    expect(done.dontAsk).toEqual({ kind: "agent_create", ok: true });
    expect(ran).toEqual([{ name: "one" }]);
    expect(install.writes).toEqual({ agent_create: "auto" });
    expect(notes).toEqual(["agent_create"]);

    const next = await ask({ name: "two" });
    expect(next.state).toBe("done");
    expect(trail()).toContain("(approvals.writes.agent_create)");
  });

  it("the row set back to ask makes the next one wait again", async () => {
    install = { policy: "notify", writes: { agent_create: "ask" } };
    const a = await ask();
    expect(a.state).toBe("pending");
    expect(a.choices).toEqual(["dont_ask"]);
  });

  it("a plain allow saves nothing, and the next one waits", async () => {
    const a = await ask();
    const done = await decide(a.id, "allow", false);
    expect(done.state).toBe("done");
    expect(done.dontAsk).toBeUndefined();
    expect(install.writes).toBeUndefined();
    expect(notes).toEqual([]);
    expect((await ask()).state).toBe("pending");
  });

  it("a denied ask saves nothing", async () => {
    const a = await ask();
    await decide(a.id, "deny");
    expect(install.writes).toBeUndefined();
    expect(notes).toEqual([]);
  });

  it("a failed save still allows and says why", async () => {
    saveFails = true;
    const a = await ask();
    const done = await decide(a.id, "allow");
    expect(done.state).toBe("done");
    expect(done.dontAsk).toEqual({
      kind: "agent_create",
      ok: false,
      error: "disk full",
    });
    expect(notes).toEqual(["agent_create: disk full"]);
  });

  const never: [
    string,
    Record<string, unknown>,
    string | undefined,
    () => void,
  ][] = [
    ["secrets", { area: "secrets" }, undefined, () => undefined],
    ["deletes", { area: "deletes" }, undefined, () => undefined],
    ["money", { area: "money" }, undefined, () => undefined],
    ["the approval policy", {}, "approval_policy", () => undefined],
    [
      "outside the sandbox or widening",
      { outside: true },
      undefined,
      () => undefined,
    ],
    [
      "a watched target",
      {},
      undefined,
      () => {
        install = { ...install, watch: ["project:north"] };
      },
    ],
    [
      "the critical list",
      {},
      undefined,
      () => {
        install = { ...install, critical: ["agent_create"] };
      },
    ],
  ];

  it.each(never)(
    "%s: no choice, and it still asks after one is saved, ask: true or not",
    async (_name, args, action, set) => {
      install = {
        policy: "ask",
        writes: { [action ?? "agent_create"]: "notify" },
      };
      set();
      for (const anyway of [false, true]) {
        const a = await ask(args, { action, anyway });
        expect(a.state).toBe("pending");
        expect(a.choices).toBeUndefined();
        await decide(a.id, "deny", false);
      }
    },
  );

  it.each([
    ["its own policy", { policy: "ask" }],
    ["its own row for the kind", { writes: { agent_create: "ask" } }],
  ] as [string, PolicySetting][])(
    "a project with %s keeps the choice, and the next one runs",
    async (_name, own) => {
      project = own;
      const first = await ask({ name: "one" });
      const done = await decide(first.id, "allow");
      expect(done.dontAsk).toEqual({
        kind: "agent_create",
        ok: true,
        project: "north",
      });
      expect(project?.writes).toEqual({ agent_create: "auto" });
      expect(install.writes).toBeUndefined();
      expect((await ask({ name: "two" })).state).toBe("done");
    },
  );

  it("a settings change saves its group's row, and ask: true runs too", async () => {
    const o = { action: "setting_change" };
    const first = await ask({}, o);
    expect(first.choices).toEqual(["dont_ask"]);
    await decide(first.id, "allow");
    expect(install.settings).toEqual({ look: "auto" });
    expect((await ask({}, { ...o, anyway: true })).state).toBe("done");
  });

  it("a saved choice wins over ask: true, and is in the audit", async () => {
    install = { policy: "ask", writes: { agent_create: "notify" } };
    const a = await ask({ name: "three" }, { anyway: true });
    expect(a.state).toBe("done");
    expect(trail()).toContain("(approvals.writes.agent_create)");
  });

  it.each([
    ["all projects set to ask", { policy: "ask" }, false, "all"],
    ["the kind's row", { writes: { agent_create: "ask" } }, false, "kind"],
    ["a watched target", { watch: ["project:north"] }, false, "watched"],
    ["the critical list", { critical: ["agent_create"] }, false, "critical"],
    ["only the agent", { policy: "notify" }, true, "agent"],
    ["the policy, though the agent asked too", { policy: "ask" }, true, "all"],
  ] as [string, PolicySetting, boolean, string][])(
    "the card says why: %s",
    async (_name, set, anyway, code) => {
      install = set;
      const a = await ask({}, { anyway });
      expect(a.why?.code).toBe(code);
      expect(a.askedBecause).toEqual(expect.any(String));
    },
  );

  it("the self-update setting has its own reason", () => {
    const r = judgeAsk(
      {
        policy: () => ({ kind: "ask", from: "server_agent.self_update: ask" }),
      },
      {
        agent: true,
        askAnyway: false,
        action: "den_update",
        project: undefined,
        mode: "personal",
        args: {},
        checked: {},
      },
    );
    expect(r.why).toEqual({ code: "self_update" });
  });

  it("the audit records the press, what it covers and a failed save", async () => {
    await decide((await ask({ name: "a" })).id, "allow");
    expect(trail()).toContain("{dont_ask: agent_create, every project}");
    install = { policy: "ask" };
    project = { policy: "ask" };
    await decide((await ask({ name: "b" })).id, "allow");
    expect(trail()).toContain("{dont_ask: agent_create, project north}");
    project = undefined;
    saveFails = true;
    await decide((await ask({ name: "c" })).id, "allow");
    expect(trail()).toContain("{dont_ask not saved: agent_create}");
  });

  it.each([
    ["saved", undefined, "bell.m.dontAsk"],
    ["not saved", "disk full", "bell.m.dontAskFailed"],
  ])(
    "the bell's line (%s) is stored as read and adds no number",
    (_name, error, key) => {
      const store = new NotificationStore(
        fs.mkdtempSync(path.join(stateDir, "bell-")),
      );
      noteDontAsk(store, { action: "agent_create", id: "x1" }, "north", error);
      expect(store.list().map((n) => [n.msg?.key, n.read])).toEqual([
        [key, true],
      ]);
      expect(store.unread()).toBe(0);
    },
  );

  it.each([
    ["every project", {}, "bell.m.dontAsk", { kind: "agent_create" }],
    [
      "one project",
      { project: "north" },
      "bell.m.dontAskIn",
      { kind: "agent_create", project: "north" },
    ],
  ])("the bell's line says where: %s", (_name, dontAskAt, key, vars) => {
    const store = new NotificationStore(
      fs.mkdtempSync(path.join(stateDir, "bell-")),
    );
    noteDontAsk(
      store,
      { action: "agent_create", id: "x2", dontAskAt },
      "north",
    );
    expect(store.list().map((n) => n.msg)).toEqual([{ key, vars }]);
  });

  it("while new versions are set to Ask, update and restart take no choice", () => {
    const now = { den_update: "ask", den_restart: "auto", pr_close: "auto" };
    expect(markSelfUpdate({ ...now }, (a) => a !== "pr_close")).toEqual({
      den_update: "self_update",
      den_restart: "self_update",
      pr_close: "auto",
    });
    expect(markSelfUpdate({ ...now }, () => false)).toEqual(now);
  });

  it("a locked kind's card names no area, so it gives the kind's reason", async () => {
    const a = await ask(
      { project: "north", approvals: { policy: "auto" }, outside: true },
      { action: "approval_policy" },
    );
    expect(a.why).toEqual({ code: "always" });
  });

  it.each([
    ["saved", undefined, "bell.m.dontAskGroup", { category: "look" }],
    [
      "not saved",
      "disk full",
      "bell.m.dontAskFailedGroup",
      { category: "look", error: "disk full" },
    ],
  ])("a settings group's bell line names it: %s", (_name, error, key, vars) => {
    const store = new NotificationStore(
      fs.mkdtempSync(path.join(stateDir, "bell-")),
    );
    noteDontAsk(
      store,
      { action: "setting_change", id: "x3", dontAskAt: { category: "look" } },
      undefined,
      error,
    );
    expect(store.list().map((n) => n.msg)).toEqual([{ key, vars }]);
  });

  it("every gate setting is in the limits group, which is what a press saves", () => {
    const keys = [...Object.keys(GATE_LIMITS), ...Object.keys(GATE_TEXT)];
    expect(keys.length).toBeGreaterThan(20);
    expect(
      keys.filter((k) => settingKind(`gate.${k}`).category !== "limits"),
    ).toEqual([]);
  });

  const gateCard = (personOnly: boolean) =>
    judgeAsk(
      { policy, dontAsk },
      {
        agent: true,
        askAnyway: false,
        action: "gate_settings_set",
        project: undefined,
        mode: "strict",
        args: {},
        checked: {
          category: "limits",
          ...(personOnly ? { personOnly: true } : {}),
        },
      },
    );

  it("a gate settings change offers its group's choice", () => {
    install = {};
    project = undefined;
    const r = gateCard(false);
    expect(r.choices).toEqual(["dont_ask"]);
    expect(r.dontAskAt).toEqual({ category: "limits" });
  });

  it("a loosening gate change still asks with the group on auto, with no button", () => {
    install = { settings: { limits: "auto" } };
    project = undefined;
    const r = gateCard(true);
    expect(r.ran).toBeNull();
    expect(r.choices).toEqual([]);
    expect(r.why?.code).toBe("always");
  });

  it("with no saved choice, ask: true waits and offers one", async () => {
    install = { policy: "notify" };
    const a = await ask({}, { anyway: true });
    expect(a.state).toBe("pending");
    expect(a.choices).toEqual(["dont_ask"]);
  });
});
