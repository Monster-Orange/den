import { randomUUID } from "crypto";
import { readRecord } from "../shared/agents/records.js";
import { embedDelivery, type Delivery } from "./hub-delivery.js";

export async function queueLine(
  stateDir: string,
  agent: string,
  text: string,
  relay: (dv: Delivery) => Promise<boolean> = async (dv) =>
    (await import("./hub-delivery-service.js")).relayMessage(dv),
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
