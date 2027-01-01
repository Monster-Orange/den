import type * as http from "http";
import {
  AgentError,
  agentDialogKind,
  checkInstruction,
  typeIntoAgent,
  type AgentsResolved,
} from "../../agents/agent-ops.js";
import { onlyOurs, recallTyped } from "../../agents/typed-box-cli.js";
import type { AgentRecord } from "../../shared/agents/records.js";
import { readUserConfig } from "../../shared/den-config.js";
import { embedSettings } from "../../apps/embed-settings.js";
import { said } from "../../notifications/said.js";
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

interface SessionNow {
  running: boolean;
  writeId?: string;
  inputAt?: string;
  shown?: boolean;
}

async function sessionNow(
  d: AgentsResolved,
  rec: AgentRecord,
  text: string,
): Promise<SessionNow | null> {
  try {
    const c = await d.connectExisting();
    if (!c) return { running: false };
    try {
      const id = rec.session.id;
      const s = (await c.list()).find((x) => x.ref.id === id);
      if (!s || s.exited) return { running: false };
      const screen = (await c.scrollback(id, 64 * 1024)).toString("utf-8");
      return {
        running: true,
        writeId: s.writeId,
        inputAt: s.inputAt,
        shown: onlyOurs(screen, text),
      };
    } finally {
      c.close();
    }
  } catch {
    return null;
  }
}

async function notSent(
  d: AgentsResolved,
  rec: AgentRecord,
  text: string,
  before: SessionNow | null,
): Promise<AgentError> {
  const after = await sessionNow(d, rec, text);
  if (after && !after.running)
    return new AgentError(`${rec.id} is not running. Resume it first.`, {
      status: 409,
      code: "not_running",
    });
  const untouched =
    before &&
    after &&
    after.writeId === before.writeId &&
    after.inputAt === before.inputAt &&
    !after.shown &&
    !recallTyped(d.stateDir(), rec.session.id)?.text.includes(text);
  return untouched
    ? new AgentError(
        `${rec.id} is running, but your message wasn't typed into it. Send it again once its input box is empty.`,
        { status: 409, code: "not_typed" },
      )
    : new AgentError(
        `${rec.id} is running, but Den couldn't confirm your message was sent. It may still be in its input box: check its terminal before you send it again.`,
        { status: 409, code: "not_submitted" },
      );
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
  const before = await sessionNow(d, rec, text);
  const sent = await send(d, rec.id, text, { sender: { kind: "person" } });
  if (!sent && (await dialogKind(d, rec.id)) !== null) throw waitingOnYou();
  if (!sent) throw await notSent(d, rec, text, before);
  said(rec.id);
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
