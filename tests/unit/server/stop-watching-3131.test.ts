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
import type { PolicyAsk } from "../../../src/approvals/dont-ask.js";
import {
  noteStopWatch,
  stopWatchDeps,
} from "../../../src/approvals/stop-watch.js";
import { decidedDetail } from "../../../src/approvals/card-extras.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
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
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-stopwatch-"));
let install: PolicySetting = {};
let project: PolicySetting | undefined;
let saveFails = false;
const ran: Record<string, unknown>[] = [];
const notes: string[] = [];

const held = (action: string) => ({
  check: (a: Record<string, unknown>) => ({
    ok: true as const,
    args: a,
    summary: `${action} ${String(a.repo ?? "")}`,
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
const actions = { repo_clone: held("repo_clone") } as unknown as HeldActions;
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
    targets: writeTargets(action, ask?.args ?? {}, workspace),
  });

const stopWatch = stopWatchDeps({
  policy,
  read: (name) => (name ? project : install),
  write: (next, name) => {
    if (saveFails) throw new Error("disk full");
    if (name) project = next;
    else install = next;
  },
  note: (a, said) => notes.push(`${a.action} ${said.item} ${said.ok}`),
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
        stopWatch,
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
  install = { policy: "notify", watch: ["repo:api"] };
  project = undefined;
  saveFails = false;
  ran.length = 0;
  notes.length = 0;
});

interface View {
  id: string;
  state: string;
  ok?: boolean;
  choices?: string[];
  why?: { code: string; item?: string };
  stopWatchAt?: { item: string; from: string[]; still?: boolean };
  stopWatch?: {
    item: string;
    ok: boolean;
    still: boolean;
    from: string[];
    error?: string;
  };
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
  return { ...((await r.json()) as View), status: r.status };
};
const ask = (args: Record<string, unknown> = {}, anyway = false) =>
  post(
    "/api/approvals",
    {
      action: "repo_clone",
      args: { repo: "acme/api", ...args },
      ...(anyway ? { ask: true, note: "a look first" } : {}),
    },
    true,
  );
const decide = (id: string, stop = true, agent = false) =>
  post(
    `/api/approvals/${id}/decide`,
    {
      decision: "allow",
      ...(stop ? { choices: { stop_watching: true } } : {}),
    },
    agent,
  );

describe("issue 3131: stop watching from the card", () => {
  it("a watch card offers it, with what it would remove from", async () => {
    const a = await ask();
    expect(a.state).toBe("pending");
    expect(a.why).toEqual({ code: "watched", item: "repo:api" });
    expect(a.choices).toEqual(["stop_watching"]);
    expect(a.stopWatchAt).toMatchObject({
      item: "repo:api",
      from: ["install"],
      still: false,
    });
  });

  it("removes every entry that matched, in both lists, and no other", async () => {
    install = {
      policy: "notify",
      watch: ["api", "repo:other", "repo:acme/api", "service:web/api"],
    };
    project = { watch: ["repo:api", "persona:x"] };
    const a = await ask();
    const done = await decide(a.id);
    expect(done.state).toBe("done");
    expect(done.stopWatch).toEqual({
      item: "repo:acme/api",
      ok: true,
      still: false,
      from: ["project", "install"],
      project: "north",
    });
    expect(install.watch).toEqual(["repo:other", "service:web/api"]);
    expect(project.watch).toEqual(["persona:x"]);
    expect(ran).toHaveLength(1);
    expect(notes).toEqual(["repo_clone repo:acme/api true"]);
    expect((await ask()).state).toBe("done");
  });

  it("leaves a second watched thing, and says it still asks", async () => {
    install = { policy: "notify", watch: ["project:north", "repo:api"] };
    const a = await ask();
    expect(a.stopWatchAt).toMatchObject({ item: "project:north", still: true });
    const done = await decide(a.id);
    expect(done.stopWatch).toMatchObject({ ok: true, still: true });
    expect(install.watch).toEqual(["repo:api"]);
    expect((await ask()).state).toBe("pending");
  });

  it.each([
    ["the policy asks", () => (install.policy = "ask"), false],
    ["the agent asked anyway", () => undefined, true],
  ])("doesn't promise silence when %s", async (_name, set, anyway) => {
    set();
    const a = await ask({}, anyway);
    expect(a.stopWatchAt?.still).toBe(true);
    expect((await decide(a.id)).stopWatch?.still).toBe(true);
  });

  it("a failed save still allows, keeps the watch and says why", async () => {
    saveFails = true;
    const a = await ask();
    const done = await decide(a.id);
    expect(done.state).toBe("done");
    expect(done.stopWatch).toMatchObject({ ok: false, error: "disk full" });
    expect(install.watch).toEqual(["repo:api"]);
    expect(notes).toEqual(["repo_clone repo:api false"]);
  });

  it("a plain allow keeps the watch", async () => {
    const a = await ask();
    const done = await decide(a.id, false);
    expect(done.state).toBe("done");
    expect(done.stopWatch).toBeUndefined();
    expect(install.watch).toEqual(["repo:api"]);
  });

  it("a deny keeps the watch, whatever choice comes with it", async () => {
    const a = await ask();
    const done = await post(
      `/api/approvals/${a.id}/decide`,
      { decision: "deny", choices: { stop_watching: true } },
      false,
    );
    expect(done.state).toBe("denied");
    expect(done.stopWatch).toBeUndefined();
    expect(install.watch).toEqual(["repo:api"]);
  });

  it("an agent can't press it", async () => {
    const a = await ask();
    const tried = await decide(a.id, true, true);
    expect(tried.status).toBe(403);
    expect(install.watch).toEqual(["repo:api"]);
    expect(ran).toEqual([]);
  });

  it.each([
    ["deletes data", { area: "deletes" }, () => undefined],
    ["widens", { outside: true }, () => undefined],
    ["is ticked critical", {}, () => (install.critical = ["repo_clone"])],
  ] as [string, Record<string, unknown>, () => unknown][])(
    "a watched write that %s takes no choice",
    async (_name, args, set) => {
      set();
      const a = await ask(args);
      expect(a.state).toBe("pending");
      expect(a.choices).toBeUndefined();
    },
  );

  it("a card already waiting on a pin still shows and can be allowed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-oldpin-"));
    const file = { file: path.join(dir, "queue.json") };
    const before = createApprovalQueue(actions, () => stateDir, file);
    const old = before.request({
      actor: "agent:asker",
      agent: "asker",
      action: "repo_clone",
      args: { repo: "acme/api" },
      summary: "repo_clone acme/api",
      params: {},
      details: [],
      why: { code: "pinned", item: "repo:api" },
    });
    const after = createApprovalQueue(actions, () => stateDir, file);
    expect(after.get(old.id)?.why).toEqual({
      code: "pinned",
      item: "repo:api",
    });
    const r = await after.decide(old.id, "allow", "s1");
    expect(r.ok && r.approval.state).toBe("done");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ["saved", { ok: true, still: false }, "bell.m.stopWatch"],
    ["another rule", { ok: true, still: true }, "bell.m.stopWatchStill"],
    ["not saved", { ok: false, still: true }, "bell.m.stopWatchFailed"],
  ])("the bell says %s", (_name, said, key) => {
    const store = new NotificationStore(
      fs.mkdtempSync(path.join(stateDir, "bell-")),
    );
    noteStopWatch(store, { action: "repo_clone", id: "x1" }, "north", {
      item: "repo:api",
      from: ["install"],
      ...said,
    });
    expect(store.list()[0]).toMatchObject({
      msg: { key, vars: { item: "api" } },
      link: "/?settings=agents.approvals_watch",
    });
  });

  it("the audit records the press and a failed save", () => {
    const approval = { action: "repo_clone", summary: "s" };
    const of = (ok: boolean) =>
      decidedDetail(
        "allow",
        {
          approval,
          stopped: { stopWatch: { item: "repo:api", ok } },
        },
        "x1",
      );
    expect(of(true)).toContain("{stop_watching: repo:api}");
    expect(of(false)).toContain("{stop_watching not saved: repo:api}");
  });
});
