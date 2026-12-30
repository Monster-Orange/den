import type http from "node:http";
import {
  readConversationPage,
  type ConversationPage,
} from "../shared/agents/conversation-view.js";
import { readConversations } from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import {
  agentHelpers,
  agentHelperTranscript,
  AgentError,
} from "./agent-ops.js";
import type { AgentsResolved } from "./agent-ops.js";
import { agentRecord } from "./import-create-cli.js";
import { methodNotAllowed, safeDecode, sendError } from "./route-reply.js";
import { sendJson } from "../ui/server/http-helpers.js";

const HELPERS_PATH =
  /^\/api\/workspaces\/([^/]+)\/agents\/([^/]+)\/helpers(?:\/([^/]+))?$/;
const CONVERSATION_PATH =
  /^\/api\/workspaces\/([^/]+)\/agents\/([^/]+)\/conversation$/;

export function readingRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: () => AgentsResolved,
): Promise<true> | null {
  const hp = HELPERS_PATH.exec(pathname);
  if (hp) return helpersRoute(req, res, hp, deps());
  const talk = CONVERSATION_PATH.exec(pathname);
  return talk ? conversationRoute(req, res, talk, deps()) : null;
}

type Unsupported = { supported: false; reason: "runtime" | "no_record" };

type Began = { freshAt?: number; handoff?: true };

function began(stateDir: string, rec: ReturnType<typeof agentRecord>): Began {
  const now = readConversations(stateDir, rec).at(-1);
  if (now?.why !== "fresh" && now?.why !== "rotation") return {};
  return {
    freshAt: Date.parse(now.from),
    ...(now.why === "rotation" ? { handoff: true } : {}),
  };
}

async function readFor(
  d: AgentsResolved,
  id: string,
  ws: string,
  q: URLSearchParams,
): Promise<({ supported: true } & ConversationPage & Began) | Unsupported> {
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  if (!rt?.conversationFile) return { supported: false, reason: "runtime" };
  const file = rt.conversationFile(rec, d.env);
  if (!file) return { supported: false, reason: "no_record" };
  const before = q.get("before");
  const { outboxFiles } = await import("../outbox/shared.js");
  const { fileStore } = await import("../outbox/outbox-file-store.js");
  const queue = fileStore(outboxFiles(d.stateDir()).messages).load()[rec.id];
  try {
    return {
      supported: true,
      ...began(d.stateDir(), rec),
      ...readConversationPage(file, {
        ...(before !== null && /^\d+$/.test(before)
          ? { before: Number(before) }
          : {}),
        limit: Number(q.get("limit") ?? "") || undefined,
        queue,
      }),
    };
  } catch {
    return { supported: false, reason: "no_record" };
  }
}

async function conversationRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  match: RegExpExecArray,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  const ws = safeDecode(match[1]);
  try {
    if (!d.workspaceExists(ws))
      throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
    const id = safeDecode(match[2]);
    const q = new URL(req.url ?? "/", "http://localhost").searchParams;
    sendJson(res, {
      agent: id,
      workspace: ws,
      ...(await readFor(d, id, ws, q)),
    });
  } catch (e) {
    sendError(res, e, ws);
  }
  return true;
}

async function helpersRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  hp: RegExpExecArray,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  const ws = safeDecode(hp[1]);
  const id = safeDecode(hp[2]);
  const helper = hp[3] === undefined ? undefined : safeDecode(hp[3]);
  try {
    if (!d.workspaceExists(ws))
      throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
    if (helper === undefined) {
      const r = await agentHelpers(d, id, ws);
      const all =
        new URL(req.url ?? "/", "http://localhost").searchParams.get("all") ===
        "1";
      sendJson(res, {
        agent: r.rec.id,
        workspace: ws,
        supported: r.supported,
        live: r.live,
        helpers: r.helpers,
        clearedCount: r.cleared.length,
        ...(r.clearedAt !== undefined ? { clearedAt: r.clearedAt } : {}),
        ...(all ? { cleared: r.cleared } : {}),
        note: r.note,
      });
      return true;
    }
    const q = new URL(req.url ?? "/", "http://localhost").searchParams;
    const limit = Number(q.get("limit") ?? "") || undefined;
    sendJson(res, await agentHelperTranscript(d, id, helper, ws, limit));
  } catch (e) {
    sendError(res, e, ws);
  }
  return true;
}
