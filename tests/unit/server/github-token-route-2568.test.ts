import { describe, expect, it } from "@jest/globals";
import type * as http from "http";
import {
  handleGithubTokenRoute,
  type GithubTokenRouteDeps,
} from "../../../src/ui/server/github-token-routes.js";

const TOKEN = "fake-gh-token-route-2568-bbbbbbbbbbbbbbbb";

async function call(
  method: string,
  body: string,
  over: Partial<GithubTokenRouteDeps> = {},
) {
  const saved: string[] = [];
  const logs: string[] = [];
  let done: (v: { body: any; status: number }) => void;
  const result = new Promise<{ body: any; status: number }>((r) => (done = r));
  const deps: GithubTokenRouteDeps = {
    isAgent: () => false,
    save: (t) => void saved.push(t),
    remove: () => true,
    view: () => ({ set: saved.length > 0, saved: saved.length > 0 }),
    log: (l) => logs.push(l),
    readBody: async () => body,
    sendJson: (_res, b, status) => done({ body: b, status: status ?? 200 }),
    ...over,
  };
  const handled = handleGithubTokenRoute(
    { method } as http.IncomingMessage,
    {} as http.ServerResponse,
    "/api/secrets/github-token",
    deps,
  );
  expect(handled).toBe(true);
  return { ...(await result), saved, logs };
}

describe("issue 2568: /api/secrets/github-token", () => {
  it("a person saves; neither the answer nor the log holds the value", async () => {
    const r = await call("POST", JSON.stringify({ token: ` ${TOKEN}\n` }));
    expect(r.status).toBe(200);
    expect(r.saved).toEqual([TOKEN]);
    expect(r.body).toEqual({ ok: true, github_token: { set: true, saved: true } });
    expect(JSON.stringify([r.body, r.logs])).not.toContain(TOKEN);
  });

  it("a save that throws never echoes the value", async () => {
    const r = await call("POST", JSON.stringify({ token: TOKEN }), {
      save: (t) => {
        throw new Error(`disk full writing ${t}`);
      },
    });
    expect(r.status).toBe(500);
    expect(r.body.code).toBe("not_saved");
    expect(JSON.stringify([r.body, r.logs])).not.toContain(TOKEN);
  });

  it.each(["POST", "DELETE"])("an agent is refused (%s)", async (m) => {
    const r = await call(m, JSON.stringify({ token: TOKEN }), {
      isAgent: () => true,
    });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("person_only");
    expect(r.saved).toEqual([]);
  });

  it.each([["{"], ["{}"], ['{"token":""}'], ['{"token":"a b"}']])(
    "refuses %s",
    async (body) => {
      const r = await call("POST", body);
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("bad_token");
      expect(r.saved).toEqual([]);
    },
  );

  it("a person removes it", async () => {
    const r = await call("DELETE", "");
    expect(r.body).toEqual({
      ok: true,
      removed: true,
      github_token: { set: false, saved: false },
    });
  });
});
