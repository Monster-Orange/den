import type http from "node:http";
import type { Principal } from "../sign-in/request-guard.js";
import type { WorktreeServer } from "./worktree-run/server.js";
import type { WorktreeRun } from "./worktree-run/store.js";

export const isWorktreeRunPath = (pathname: string): boolean =>
  pathname === "/api/agents/self/worktree-runs/end" ||
  pathname === "/api/worktree-runs" ||
  pathname === "/api/worktree-runs/end";

type Server = {
  runs: () => readonly Pick<WorktreeRun, "address" | "agent" | "workspace">[];
  end: WorktreeServer["end"];
};

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

const refuse = (status: number, code: string, error: string): Answer => ({
  status,
  body: { ok: false, code, error },
});

async function end(server: Server, address: string): Promise<Answer> {
  const r = await server.end(address);
  return {
    status: r.ok ? 200 : 500,
    body: { service: address, ...r },
  };
}

export async function endOwnRun(
  server: Server,
  me: { actor: string; workspace: string },
  service: string,
): Promise<Answer> {
  const run = server
    .runs()
    .find(
      (r) =>
        r.agent === me.actor &&
        r.workspace === me.workspace &&
        (r.address === service || r.address.split("/")[0] === service),
    );
  return run
    ? end(server, run.address)
    : refuse(404, "no_run", `you have no worktree run of ${service}`);
}

export async function handleWorktreeRunRoutes(
  req: http.IncomingMessage,
  pathname: string,
  o: {
    server: WorktreeServer;
    principal: Principal | null | undefined;
    readBody: (req: http.IncomingMessage) => Promise<string>;
    send: (body: unknown, status: number) => void;
  },
): Promise<void> {
  const answer = (a: Answer) => o.send(a.body, a.status);
  if (pathname === "/api/worktree-runs" && req.method === "GET")
    return answer({
      status: 200,
      body: { ok: true, runs: o.server.runs(), failures: o.server.failures() },
    });
  if (pathname === "/api/worktree-runs" || req.method !== "POST")
    return answer(refuse(405, "method", "method not allowed"));
  let service = "";
  try {
    const body = JSON.parse((await o.readBody(req)) || "{}") as {
      service?: unknown;
    };
    service = typeof body.service === "string" ? body.service : "";
  } catch {
    return answer(refuse(400, "body", "the body must be JSON: { service }"));
  }
  if (!service) return answer(refuse(400, "body", "give service"));
  const who = o.principal;
  if (pathname === "/api/agents/self/worktree-runs/end")
    return who?.kind === "agent"
      ? answer(
          await endOwnRun(
            o.server,
            {
              actor: who.actor.slice("agent:".length),
              workspace: who.workspace,
            },
            service,
          ),
        )
      : answer(refuse(403, "agent_only", "only an agent ends its own run"));
  if (who?.kind === "agent")
    return answer(refuse(403, "person_only", "only the person ends any run"));
  return answer(await end(o.server, service));
}
