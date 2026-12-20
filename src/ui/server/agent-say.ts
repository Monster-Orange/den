import type * as http from "http";
import {
  AgentError,
  agentDialogKind,
  checkInstruction,
  typeIntoAgent,
  type AgentsResolved,
} from "../../agents/agent-ops.js";
import type { AgentRecord } from "../../shared/agents/records.js";
import { readUserConfig } from "../../shared/den-config.js";
import { embedSettings } from "../../apps/embed-settings.js";
import { readBody } from "./http-helpers.js";
import {
  MAX_SHARED,
  checkSharedPage,
  composeMessage,
  type SharedPage,
} from "./shared-page.js";

export interface SayLimits {
  urlMax: number;
  maxBytes: number;
}

export function sayLimits(): SayLimits {
  const e = embedSettings(readUserConfig());
  return { urlMax: e.url_max_chars, maxBytes: e.context_max_kb * 1024 };
}

export async function sayBody(
  req: http.IncomingMessage,
  limits: SayLimits = sayLimits(),
): Promise<{ text: string; pages: SharedPage[] }> {
  const raw = await readBody(req).catch(() => "");
  if (Buffer.byteLength(raw) > 64 * 1024 + MAX_SHARED * limits.maxBytes)
    throw new AgentError("request too large", {
      status: 413,
      code: "context_too_large",
    });
  let v: unknown;
  try {
    v = JSON.parse(raw || "{}");
  } catch {
    throw new AgentError("invalid JSON", { usage: true });
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new AgentError("the body must be an object: { text, context? }", {
      usage: true,
    });
  for (const k of Object.keys(v))
    if (k !== "text" && k !== "context")
      throw new AgentError(`${k}: unknown field (say takes text, context)`, {
        usage: true,
      });
  const b = v as { text?: unknown; context?: unknown };
  const text = checkInstruction(b.text) ?? "";
  const given =
    b.context === undefined || b.context === null
      ? []
      : Array.isArray(b.context)
        ? b.context
        : [b.context];
  if (given.length > MAX_SHARED)
    throw new AgentError(`at most ${MAX_SHARED} shared pages at once`, {
      usage: true,
      code: "context_shape",
    });
  const pages = given.map((c) => checkSharedPage(c, limits));
  if (!text && !pages.length)
    throw new AgentError("write a message first", {
      usage: true,
      code: "empty",
    });
  return { text, pages };
}

export async function typeMessage(
  d: AgentsResolved,
  rec: AgentRecord,
  text: string,
  send: typeof typeIntoAgent = typeIntoAgent,
  dialogKind: typeof agentDialogKind = agentDialogKind,
): Promise<void> {
  if (rec.stoppedAt && rec.endedBy?.stoppedAt === rec.stoppedAt)
    throw new AgentError(
      `${rec.id} was ended: its pull requests are merged or closed. Resume it to keep its conversation.`,
      { status: 409, code: "worker_ended" },
    );
  if (rec.stoppedAt)
    throw new AgentError(`${rec.id} is stopped. Resume it first.`, {
      status: 409,
      code: "not_running",
    });
  const waitingOnYou = () =>
    new AgentError(
      `${rec.id} is waiting on you in its terminal. Answer it there first.`,
      { status: 409, code: "dialog_open" },
    );
  if ((await dialogKind(d, rec.id)) !== null) throw waitingOnYou();
  const sent = await send(d, rec.id, text, { sender: { kind: "person" } });
  if (!sent && (await dialogKind(d, rec.id)) !== null) throw waitingOnYou();
  if (!sent)
    throw new AgentError(`${rec.id} is not running. Resume it first.`, {
      status: 409,
      code: "not_running",
    });
  const { notificationDeps } =
    await import("../../notifications/notification-service.js");
  notificationDeps().attention.answered(rec.id);
}

export async function sayToAgent(
  d: AgentsResolved,
  rec: AgentRecord,
  req: http.IncomingMessage,
): Promise<string> {
  const { text, pages } = await sayBody(req);
  const message = composeMessage(text, pages);
  await typeMessage(d, rec, message);
  return message;
}
