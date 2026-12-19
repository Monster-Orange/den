import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { readRecord } from "../../../src/shared/agents/records.js";
import { claudeSlug } from "../../../src/shared/agents/conversations.js";
import { verifyActorToken } from "../../../src/sign-in/actor-token.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  await cleanupRigs();
});

const TOKEN = "0f1e2d3c-aaaa-bbbb-cccc-000000000002";

function conversation(r: Rig, cwd: string): void {
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", claudeSlug(cwd));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${TOKEN}.jsonl`);
  fs.writeFileSync(
    file,
    `${JSON.stringify({ type: "user", cwd, message: { content: "Tidy" } })}\n`,
  );
  const t = new Date(Date.now() - 10 * 60_000);
  fs.utimesSync(file, t, t);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
}

function endOnTerm(r: Rig): void {
  r.deps.stopWaitMs = 3_000;
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
}

interface Api {
  r: Rig;
  call(
    method: string,
    p: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<{ status: number; json: Record<string, unknown> }>;
}

async function api(): Promise<Api> {
  const r = await rig();
  const server = http.createServer((req, res) => {
    jsonApiErrors(res, newRequestId());
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    const bearer = /^Bearer (den_at_\S+)$/.exec(
      String(req.headers.authorization ?? ""),
    );
    const t = bearer ? verifyActorToken(r.stateDir, bearer[1]) : null;
    if (t)
      setPrincipal(req, {
        kind: "agent",
        actor: t.actor,
        workspace: t.workspace,
        grants: t.grants,
        session: t.session,
      });
    handleAgentRoutes(req, res, p, { agents: r.deps })
      .then((handled) => {
        if (!handled) {
          res.writeHead(404);
          res.end("{}");
        }
      })
      .catch((e: Error) => {
        res.writeHead(500);
        res.end(JSON.stringify({ error: e.message }));
      });
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "localhost", res));
  const port = (server.address() as AddressInfo).port;
  return {
    r,
    async call(method, p, body, headers = {}) {
      const res = await fetch(`http://localhost:${port}${p}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return {
        status: res.status,
        json: (await res.json()) as Record<string, unknown>,
      };
    },
  };
}

const A = "acme:notes";
const B = "acme:tidy";
const IMPORT = `/api/workspaces/north/conversations/${TOKEN}/import`;
const PERSONA = "/api/workspaces/north/agents/planner/persona";

async function started(a: Api, skillsOff?: string[]): Promise<void> {
  endOnTerm(a.r);
  fs.mkdirSync(path.join(a.r.dir, "claude-config", "projects"), {
    recursive: true,
  });
  a.r.deps.env = {
    ...a.r.deps.env,
    CLAUDE_CONFIG_DIR: path.join(a.r.dir, "claude-config"),
  };
  const out = await a.call("POST", "/api/workspaces/north/agents", {
    persona: "planner",
    ...(skillsOff ? { skillsOff } : {}),
  });
  expect(out.status).toBe(200);
}

describe("2838: Bring in carries the skills the person turned off", () => {
  it("the new agent keeps skillsOff on its record", async () => {
    const a = await api();
    conversation(a.r, a.r.wsDir("north"));
    const out = await a.call("POST", IMPORT, {
      persona: "planner",
      skillsOff: [A, A, B],
    });
    expect(out.status).toBe(200);
    expect(readRecord(a.r.stateDir, "planner")!.skillsOff).toEqual([A, B]);
  });

  it("no choice sent: no skillsOff on the record", async () => {
    const a = await api();
    conversation(a.r, a.r.wsDir("north"));
    expect((await a.call("POST", IMPORT, { persona: "planner" })).status).toBe(
      200,
    );
    expect(readRecord(a.r.stateDir, "planner")!.skillsOff).toBeUndefined();
  });

  it("a bad list is a usage error and starts nothing", async () => {
    const a = await api();
    conversation(a.r, a.r.wsDir("north"));
    const out = await a.call("POST", IMPORT, {
      persona: "planner",
      skillsOff: ["nope"],
    });
    expect(out.status).toBe(400);
    expect(readRecord(a.r.stateDir, "planner")).toBeNull();
    expect(a.r.made).toHaveLength(0);
  });
});

describe("2838: Change persona carries the skills the person turned off", () => {
  it("saves the new choice with the agent, and it is kept on resume", async () => {
    const a = await api();
    await started(a, [A]);
    const out = await a.call("POST", PERSONA, {
      persona: "reviewer",
      when: "now",
      skillsOff: [B],
    });
    expect(out.status).toBe(200);
    const rec = readRecord(a.r.stateDir, "planner")!;
    expect(rec.persona).toBe("reviewer");
    expect(rec.skillsOff).toEqual([B]);
  });

  it("an empty list turns every skill back on", async () => {
    const a = await api();
    await started(a, [A]);
    expect(
      (
        await a.call("POST", PERSONA, {
          persona: "reviewer",
          when: "now",
          skillsOff: [],
        })
      ).status,
    ).toBe(200);
    expect(readRecord(a.r.stateDir, "planner")!.skillsOff).toBeUndefined();
  });

  it("no choice sent: the earlier one stays", async () => {
    const a = await api();
    await started(a, [A]);
    expect(
      (await a.call("POST", PERSONA, { persona: "reviewer", when: "now" }))
        .status,
    ).toBe(200);
    expect(readRecord(a.r.stateDir, "planner")!.skillsOff).toEqual([A]);
  });

  it("the same persona with a different choice is a change, not a refusal", async () => {
    const a = await api();
    await started(a, [A]);
    const out = await a.call("POST", PERSONA, {
      persona: "planner",
      when: "now",
      skillsOff: [B],
    });
    expect(out.status).toBe(200);
    expect(readRecord(a.r.stateDir, "planner")!.skillsOff).toEqual([B]);
  });

  it("the same persona with the same choice is still refused", async () => {
    const a = await api();
    await started(a, [A]);
    const out = await a.call("POST", PERSONA, {
      persona: "planner",
      when: "now",
      skillsOff: [A],
    });
    expect(out.status).toBe(400);
  });

  it("a bad list is a usage error and changes nothing", async () => {
    const a = await api();
    await started(a, [A]);
    const out = await a.call("POST", PERSONA, {
      persona: "reviewer",
      when: "now",
      skillsOff: "acme:tidy",
    });
    expect(out.status).toBe(400);
    expect(readRecord(a.r.stateDir, "planner")!.persona).toBe("planner");
  });
});
