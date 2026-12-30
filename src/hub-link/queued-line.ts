import { randomUUID } from "crypto";
import { readRecord } from "../shared/agents/records.js";
import { embedDelivery, EMBED_PREFIX, type Delivery } from "./hub-delivery.js";

type Relay = (dv: Delivery) => Promise<boolean>;

let lineRelay: Relay = async () => false;

export function setLineRelay(relay: Relay): void {
  lineRelay = relay;
}

let landed: (id: string) => boolean = () => false;

export function setLineLanded(seen: (id: string) => boolean): void {
  landed = seen;
}

export const lineLanded = (id: string): boolean => landed(id);

export async function queueLine(
  stateDir: string,
  agent: string,
  text: string,
  relay: Relay = lineRelay,
  id = `line-${randomUUID()}`,
): Promise<boolean> {
  const rec = readRecord(stateDir, agent);
  if (!rec) return false;
  return relay(
    embedDelivery({
      id,
      agent,
      project: rec.workspace,
      origin: "Den",
      text,
      at: Date.now(),
    }),
  );
}

export async function holdLine(
  stateDir: string,
  agent: string,
  text: string,
  relay: Relay = lineRelay,
): Promise<string | null> {
  const id = `line-coach-${randomUUID()}`;
  return (await queueLine(stateDir, agent, text, relay, id))
    ? `${EMBED_PREFIX}${id}`
    : null;
}
