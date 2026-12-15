import { randomUUID } from "crypto";
import { readRecord } from "../shared/agents/records.js";
import { embedDelivery, type Delivery } from "./hub-delivery.js";

type Relay = (dv: Delivery) => Promise<boolean>;

let lineRelay: Relay = async () => false;

export function setLineRelay(relay: Relay): void {
  lineRelay = relay;
}

export async function queueLine(
  stateDir: string,
  agent: string,
  text: string,
  relay: Relay = lineRelay,
): Promise<boolean> {
  const rec = readRecord(stateDir, agent);
  if (!rec) return false;
  return relay(
    embedDelivery({
      id: `line-${randomUUID()}`,
      agent,
      project: rec.workspace,
      origin: "Den",
      text,
      at: Date.now(),
    }),
  );
}
