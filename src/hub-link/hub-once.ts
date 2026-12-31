import { createHash } from "node:crypto";
import type { DeliveryAgents } from "./hub-delivery-types.js";

export const onceFor = (deliveryId: string): string =>
  `hub-${createHash("sha256").update(deliveryId).digest("hex").slice(0, 24)}`;

export const holdsIn =
  (
    outbox: () => Promise<{
      status(agent: string): {
        id: string;
        state: string;
        handovers: number;
      }[];
    }>,
  ): NonNullable<DeliveryAgents["holds"]> =>
  async (agent, once) =>
    (await outbox())
      .status(agent)
      .some(
        (m) =>
          m.id === onceFor(once) && (m.state !== "failed" || m.handovers > 0),
      );
