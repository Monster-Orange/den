import type { OutboxMsg, Sender } from "../../outbox/outbox.js";

export interface ItemSender {
  kind: "you" | "agent" | "hub" | "den" | "summary" | "unknown";
  name?: string;
}

export interface Attributed {
  from: ItemSender;
  text: string;
  msg?: OutboxMsg;
}

type Json = Record<string, unknown>;

const WRAPPED =
  /^Another Claude session sent a message:\n([\s\S]*)\n\nThis came from another Claude session[\s\S]*$/;
const MARK = /^\[den:([\w-]+)( again)?\] /;
const CROSS =
  /^<cross-session-message\b[^>]*>\n?([\s\S]*?)\n?<\/cross-session-message>/;

const fromSender = (s: Sender): ItemSender =>
  s.kind === "person"
    ? { kind: "you" }
    : s.kind === "agent"
      ? { kind: "agent", name: s.name }
      : { kind: s.kind };

function marked(
  id: string,
  again: boolean,
  rest: string,
  queue: OutboxMsg[],
): Attributed {
  const text = again ? rest.slice(rest.indexOf("\n") + 1) : rest;
  const msg = queue.find((m) => m.id === id);
  return msg && msg.text === text
    ? { from: fromSender(msg.sender), text, msg }
    : { from: { kind: "unknown" }, text };
}

const DEN_OPENINGS =
  /^\s*(Den: |from: Den|Den (relaunched you|restarted you|started you fresh)\b|Your person has not answered these questions)/;

function typedSender(text: string): ItemSender {
  if (DEN_OPENINGS.test(text)) return { kind: "den" };
  if (/^from: [^\n]*via: Hub/.test(text)) return { kind: "hub" };
  return { kind: "you" };
}

export function attribute(
  said: string,
  rec: Json,
  queue: OutboxMsg[],
): Attributed | null {
  if (rec.isCompactSummary === true)
    return { from: { kind: "summary" }, text: said };
  const origin = (rec.origin ?? {}) as {
    kind?: unknown;
    name?: unknown;
    from?: unknown;
    body?: unknown;
  };
  if (origin.kind === "task-notification") return null;
  const inner = WRAPPED.exec(said)?.[1] ?? said;
  const mark = MARK.exec(inner);
  if (mark)
    return marked(mark[1], !!mark[2], inner.slice(mark[0].length), queue);
  const unnamed =
    origin.kind !== "peer" ||
    (!origin.name &&
      (origin.from ?? "unknown") === "unknown" &&
      !CROSS.test(inner));
  const own = unnamed
    ? [...queue]
        .reverse()
        .find((m) => m.sender.kind === "person" && m.text === inner)
    : undefined;
  if (own) return { from: { kind: "you" }, text: inner, msg: own };
  if (origin.kind === "peer") {
    const cross = CROSS.exec(inner);
    const name =
      typeof origin.name === "string" ? origin.name.split(":").pop() : "";
    return name
      ? {
          from: { kind: "agent", name },
          text:
            typeof origin.body === "string"
              ? origin.body
              : (cross?.[1] ?? inner),
        }
      : { from: { kind: "unknown" }, text: cross?.[1] ?? inner };
  }
  return {
    from: origin.kind === "human" ? typedSender(inner) : { kind: "unknown" },
    text: inner,
  };
}
