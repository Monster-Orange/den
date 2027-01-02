import type { AgentsResolved } from "../agents/deps-cli.js";
import { typeIntoAgent as rawTypeIntoAgent } from "../agents/input-cli.js";
import { readUserConfig } from "../shared/den-config.js";
import type { SendOpts, Sender } from "./outbox.js";
import { socketRouteEnabled } from "./socket-switch.js";

type Opts = {
  ready?: () => Promise<boolean>;
  onDraft?: "wait" | "refuse";
  recordId?: string;
  deliveryId?: string;
  sender?: Sender;
  onceId?: string;
  expiresAt?: number;
  onSpent?: () => void;
};
type Typing = (
  d: AgentsResolved,
  id: string,
  text: string,
  opts?: Opts,
) => Promise<boolean | "not-ready">;
type Queue = {
  send(agent: string, text: string, sender: Sender, o?: SendOpts): string;
  tick(agent: string): Promise<void>;
  status(
    agent: string,
  ): { id: string; state: string; route?: string; handovers?: number }[];
};

const routes = new Map<string, string>();

export const lastRoute = (agent: string): string | undefined =>
  routes.get(agent);

const noteRoute = (agent: string, route: string | undefined): void => {
  if (route) routes.set(agent, route);
  else routes.delete(agent);
};

export const throughOutbox =
  (
    raw: Typing,
    on: () => boolean,
    outbox: (d: AgentsResolved) => Promise<Queue>,
  ): Typing =>
  async (d, id, text, opts) => {
    let enabled = false;
    try {
      enabled = on();
    } catch {
      enabled = false;
    }
    if (!enabled) {
      noteRoute(id, "typing");
      return raw(d, id, text, opts);
    }
    if (opts?.ready && !(await opts.ready())) return "not-ready";
    const queue = await outbox(d);
    const msg = queue.send(id, text, opts?.sender ?? { kind: "den" }, {
      ...(opts?.onceId === undefined ? {} : { id: opts.onceId }),
      ...(opts?.expiresAt === undefined ? {} : { expiresAt: opts.expiresAt }),
      ...(opts?.onSpent ? { keepSpent: true } : {}),
    });
    await queue.tick(id);
    const sent = queue.status(id).find((m) => m.id === msg);
    noteRoute(id, sent?.route);
    if (sent?.state === "failed" && sent.handovers) opts?.onSpent?.();
    return sent?.state !== "failed";
  };

const shared = async (d: AgentsResolved) =>
  (await import("./shared.js")).sharedOutbox(d);

export async function awaitingSeen(
  d: AgentsResolved,
  agent: string,
  outbox: typeof shared = shared,
): Promise<boolean> {
  return (await outbox(d))
    .status(agent)
    .some((m) => m.state === "waiting" || m.state === "handed");
}

export async function handedUnseen(
  d: AgentsResolved,
  agent: string,
): Promise<boolean> {
  const queue = await (await import("./shared.js")).sharedOutbox(d);
  const open = queue
    .status(agent)
    .filter((m) => m.state === "waiting" || m.state === "handed");
  return (
    open.length > 0 &&
    open.every((m) => m.state === "handed" && m.route === "socket")
  );
}

export const seenFor = (d: AgentsResolved) => ({
  awaitingSeen: (id: string) => awaitingSeen(d, id),
  unseen: (id: string) => handedUnseen(d, id),
});

const through = throughOutbox(
  rawTypeIntoAgent as Typing,
  () => socketRouteEnabled(readUserConfig),
  shared,
);

export function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts?: Omit<Opts, "ready">,
): Promise<boolean>;
export function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts: Opts & { ready: () => Promise<boolean> },
): Promise<boolean | "not-ready">;
export function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts?: Opts,
): Promise<boolean | "not-ready"> {
  return through(d, id, text, opts);
}
