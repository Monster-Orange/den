import type { Sender } from "../outbox/outbox.js";
import type { JournalEntry } from "./hub-delivery-journal.js";
import type {
  Delivery,
  DeliveryHealth,
  DeliveryOwner,
  SeenDeliveries,
} from "./hub-delivery.js";

export type GoneWhy = "agent_removed" | "no_agent" | "cannot_resume";

export type AgentState = "missing" | "stopped" | "busy" | "idle";

export interface DeliveryHub {
  stream(lastId: string | null, signal: AbortSignal): AsyncIterable<string>;
  list(after: string | null): Promise<unknown[]>;
  ack(id: string, body: Record<string, unknown>): Promise<void>;
}

export interface DeliveryAgents {
  state(agent: string): Promise<AgentState>;
  turnState?(agent: string): Promise<AgentState>;
  awaitingSeen?(agent: string): Promise<boolean>;
  type(
    agent: string,
    text: string,
    sender?: Sender,
    deliveryId?: string,
    o?: { once: string; onSpent: () => void },
  ): Promise<boolean>;
  holds?(agent: string, once: string): Promise<boolean>;
  route?(agent: string): string | undefined;
  unseen?: (agent: string) => Promise<boolean>;
  turnEnded?(
    agent: string,
    said: readonly string[],
    since: number,
  ): Promise<boolean>;
  notAtPrompt?(agent: string): boolean;
  busyReason?(agent: string): string | null;
  why?(agent: string): Promise<HeldCode | null>;
  hubTools?(agent: string): boolean | null;
  cannotResume?: (agent: string) => boolean | Promise<boolean>;
  owns?(agent: string, project: string): Promise<boolean>;
  instance?(agent: string): string | null;
  agentLink?(agent: string): string | null;
}

export type HeldWhy = "not_at_prompt" | "permission";

export const HELD_CODES = [
  "busy",
  "not_at_prompt",
  "trust",
  "permission",
  "paused",
  "stopped",
  "owner",
  "unread",
  "draft",
  "hub_tools",
] as const;
export type HeldCode = (typeof HELD_CODES)[number];

export const HELD_WORDS: Record<HeldCode, string> = {
  busy: "the agent is busy with a turn",
  not_at_prompt:
    "the agent's turn is over, but its input prompt isn't on its screen yet",
  trust: "a question about trusting its folder is on its screen",
  permission: "a permission question is on its screen",
  paused: "it is paused after a compaction loop until its person goes on",
  stopped: "the agent isn't running; typed when it next runs",
  owner: "still asking Hub who its person is; typed once Hub answers",
  unread: "couldn't read the agent's state in time; trying again",
  draft:
    "its person is typing a message to it; typed once they send or clear it",
  hub_tools: "its Hub tools didn't load; typed once it restarts",
};

export const HELD_PERMISSION_ACK = "the agent is asking for permission";

export const ACK_WORDS = {
  agent_removed: "the agent was removed before it got this",
  no_agent: "this install has no agent with that id",
  cannot_resume: "can't be resumed: Den can't find its runtime on this machine",
  stopped: "the agent stopped before it finished",
  noAnswer: "typed in; no answer yet",
  notConfirmed: "couldn't confirm that it reached the agent",
} as const;

export interface DeliveryLoopDeps {
  hub: DeliveryHub;
  agents: DeliveryAgents;
  ackHeld?: () => boolean;
  owner: () => DeliveryOwner | null;
  ownerWanted?: () => void;
  seen: SeenDeliveries;
  feedSeen?: SeenDeliveries;
  pasteMaxChars?: () => number;
  queueMaxAgeMs?: () => number;
  heartbeatMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  retryMs?: { first: number; max: number };
  pollMs?: number;
  log?: (line: string) => void;
  held?: (dv: Delivery) => void;
  heldNote?: (
    agent: string,
    n: number,
    waitedMs: number,
    why?: HeldCode,
  ) => void;
  stateTimeoutMs?: number;
  typeTimeoutMs?: number;
  answerTimeoutMs?: number;
  noAnswer?: (
    agent: string,
    w: { count: number; minutes: number; artifact?: string; url?: string },
  ) => void;
  answered?: (agent: string) => void;
  testInstall?: () => boolean;
  approved?: (dv: Delivery) => void;
  journal?: (e: JournalEntry) => void;
  finished?: (
    agent: string,
    w: { count: number; artifact?: string; url?: string },
  ) => void;
  onHealth?: (h: DeliveryHealth) => void;
  health0?: { lastDeliveryAt?: number | null; cursorAt?: number | null };
  gone?: (agent: string, n: number, why: GoneWhy) => void;
  goneKeepMs?: () => number;
  staleMs?: () => number;
  silenceMs?: () => number;
}

export interface AgentHubWork {
  working: number;
  queued: number;
  artifact?: string;
  url?: string;
  held?: HeldWhy;
  link?: string;
}

export function heldKindOf(
  code: HeldCode | undefined,
  notAtPrompt: boolean,
): HeldWhy | undefined {
  if (code === "permission") return "permission";
  return notAtPrompt || code === "not_at_prompt" ? "not_at_prompt" : undefined;
}

export function heldQueuedAck(
  code: HeldCode,
  agent: string | undefined,
  agents: Pick<DeliveryAgents, "agentLink">,
): { state: "queued"; reason: string } {
  if (code !== "permission")
    return { state: "queued", reason: HELD_WORDS[code] };
  const link = agent && agents.agentLink?.(agent);
  return {
    state: "queued",
    reason: link
      ? `${HELD_PERMISSION_ACK}; Allow it at ${link}`
      : HELD_PERMISSION_ACK,
  };
}
