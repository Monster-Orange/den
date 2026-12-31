import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { conversationsFile } from "../../../src/shared/agents/records.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { agentRefusal } from "../../../src/sign-in/request-guard.js";
import { routeClass } from "../../../src/sign-in/route-classes.js";
import { agentViewScopeRefusal } from "../../../src/shared/agent-view.js";
import { fixtureScopeRefusal } from "../../../src/test-installs/fixture-person.js";
import { REDACTED } from "../../../src/secrets/redact.js";
import { cleanupRigs, rig } from "../agents/helpers/rig.js";
import { seedScout, TOKEN } from "../agents/helpers/seed-helpers.js";

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  await cleanupRigs();
});

const ROUTE = "/api/workspaces/north/agents/scout/conversation";
const SECRET = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";

type Item = {
  id: string;
  kind: string;
  text: string;
  tool?: string;
  at?: number;
  from?: { kind: string; name?: string };
};
type View = {
  freshAt?: number;
  handoff?: boolean;
  pending?: { id: string; state: string; reason?: string; text: string }[];
  supported: boolean;
  reason?: string;
  items?: Item[];
  older?: number | null;
};

const user = (content: unknown, more: object = {}) => ({
  type: "user",
  timestamp: "2026-11-01T10:00:00.000Z",
  message: { role: "user", content },
  ...more,
});
const said = (...content: object[]) => ({
  type: "assistant",
  timestamp: "2026-11-01T10:00:01.000Z",
  message: { role: "assistant", content },
});
const text = (t: string) => ({ type: "text", text: t });

async function api(
  records: object[] | null,
  queued: object[] = [],
  why = "start",
) {
  const r = await rig();
  const home = path.join(r.dir, "home");
  r.deps.env = { ...r.deps.env, HOME: home };
  seedScout(r.stateDir, r.wsDir("north"), home, {});
  fs.mkdirSync(path.join(r.stateDir, "agent-files", "scout"), {
    recursive: true,
  });
  fs.writeFileSync(
    conversationsFile(r.stateDir, "scout"),
    JSON.stringify([{ id: TOKEN, from: "2026-11-01T09:00:00.000Z", why }]),
  );
  fs.writeFileSync(
    path.join(r.stateDir, "outbox.json"),
    JSON.stringify({ scout: queued }),
  );
  const file = path.join(
    home,
    ".claude",
    "projects",
    "-work-north",
    `${TOKEN}.jsonl`,
  );
  if (records)
    fs.writeFileSync(
      file,
      records.map((o) => JSON.stringify(o)).join("\n") + "\n",
    );
  else fs.rmSync(file, { force: true });
  const server = http.createServer((req, res) => {
    jsonApiErrors(res, newRequestId());
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    handleAgentRoutes(req, res, p, { agents: r.deps }).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end("{}");
      }
    });
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "localhost", res));
  const port = (server.address() as AddressInfo).port;
  return async (p: string, method = "GET") => {
    const res = await fetch(`http://localhost:${port}${p}`, { method });
    const body = await res.text();
    return {
      status: res.status,
      json: (body ? JSON.parse(body) : {}) as View,
    };
  };
}

describe("issue 302: an agent's conversation as text", () => {
  it("gives messages, answers with their line breaks, and tool steps, oldest first", async () => {
    const get = await api([
      user("Write the notes."),
      said(text("Done:\n\n- one\n- two"), {
        type: "tool_use",
        name: "Read",
        input: { file_path: "CHANGELOG.md" },
      }),
      user([{ type: "tool_result", content: "file body" }]),
      user("meta", { isMeta: true }),
      { ...said(text("side")), isSidechain: true },
    ]);
    const { status, json } = await get(ROUTE);
    expect(status).toBe(200);
    expect(json.supported).toBe(true);
    expect(json.older).toBeNull();
    expect(json.items!.map((i) => [i.kind, i.tool ?? null, i.text])).toEqual([
      ["incoming", null, "Write the notes."],
      ["text", null, "Done:\n\n- one\n- two"],
      ["tool", "Read", "CHANGELOG.md"],
    ]);
    expect(new Set(json.items!.map((i) => i.id)).size).toBe(3);
  });

  it("says who sent each message from the queue, and lists what has not arrived", async () => {
    const queued = (id: string, t: string, more: object) => ({
      id,
      text: t,
      sender: { kind: "person" },
      handovers: 1,
      createdAt: 1,
      ...more,
    });
    const get = await api(
      [user("Ship it.", { origin: { kind: "human" } })],
      [
        queued("m1", "Ship it.", { state: "delivered" }),
        queued("m2", `use ${SECRET}`, { state: "failed", reason: "gone" }),
      ],
    );
    const { json } = await get(ROUTE);
    expect(json.items!.map((i) => i.from?.kind)).toEqual(["you"]);
    expect(json.pending).toEqual([
      {
        id: "m2",
        state: "failed",
        reason: "gone",
        text: `use ${REDACTED}`,
        redacted: true,
      },
    ]);
  });

  it("says when the conversation began, only after a fresh start", async () => {
    const at = Date.parse("2026-11-01T09:00:00.000Z");
    for (const [why, expected] of [
      ["start", undefined],
      ["bring-in", undefined],
      ["fresh", at],
      ["rotation", at],
    ] as const) {
      const get = await api([user("go")], [], why);
      const view = (await get(ROUTE)).json;
      expect(view.freshAt).toBe(expected);
      expect(view.handoff).toBe(why === "rotation" ? true : undefined);
    }
  });

  it("hides secrets in every kind of item before it leaves the server", async () => {
    const get = await api([
      user(`the token is ${SECRET}`),
      said(text(`got ${SECRET}`), {
        type: "tool_use",
        name: "Bash",
        input: { command: `curl -H "Authorization: Bearer ${SECRET}" x` },
      }),
    ]);
    const { json } = await get(ROUTE);
    expect(json.items).toHaveLength(3);
    expect(JSON.stringify(json)).not.toContain(SECRET);
    for (const i of json.items!) expect(i.text).toContain(REDACTED);
  });

  it("pages backwards with older, with no gap and no repeat", async () => {
    const get = await api(
      Array.from({ length: 7 }, (_, n) => said(text(`step ${n}`))),
    );
    const seen: string[] = [];
    let before = "";
    for (let page = 0; page < 5; page++) {
      const { json } = await get(`${ROUTE}?limit=3${before}`);
      seen.unshift(...json.items!.map((i) => i.text));
      if (json.older === null) break;
      before = `&before=${json.older}`;
    }
    expect(seen).toEqual(Array.from({ length: 7 }, (_, n) => `step ${n}`));
  });

  it("says why when there is no record to read", async () => {
    const get = await api(null);
    const { status, json } = await get(ROUTE);
    expect(status).toBe(200);
    expect([json.supported, json.reason]).toEqual([false, "no_record"]);
  });

  it("is read-only, and an unknown agent is 404", async () => {
    const get = await api([user("hi")]);
    expect((await get(ROUTE, "POST")).status).toBe(405);
    expect(
      (await get("/api/workspaces/north/agents/nobody/conversation")).status,
    ).toBe(404);
  });

  it("a test login and an agent's page view are kept out, as from a terminal", () => {
    expect(fixtureScopeRefusal("GET", ROUTE, "readonly")).not.toBeNull();
    expect(
      agentViewScopeRefusal("GET", ROUTE, "readonly", "scout"),
    ).not.toBeNull();
  });

  it("an agent's token reads its own conversation only, as with the terminal", () => {
    const as = (name: string, workspace = "north") =>
      agentRefusal(
        {
          kind: "agent",
          actor: `agent:${name}`,
          workspace,
          grants: [],
          session: { id: "s1", name: `acme-${workspace}:${name}` },
        },
        "GET",
        ROUTE,
        routeClass("GET", ROUTE)!,
      );
    expect(routeClass("GET", ROUTE)).toBe("readonly");
    expect(as("scout")).toBeNull();
    expect(as("other")).not.toBeNull();
    expect(as("scout", "south")).not.toBeNull();
  });
});
