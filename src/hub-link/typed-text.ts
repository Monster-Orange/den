import {
  deliveryText,
  EMBED_PREFIX,
  type Delivery,
  type DeliveryOwner,
} from "./hub-delivery.js";

const LATE_MINUTES = 2;

export function typedText(d: Delivery, now: number, o: DeliveryOwner): string {
  const text = d.text ?? deliveryText(d, o);
  if (!d.id.startsWith(EMBED_PREFIX)) return text;
  const at = Date.parse(d.createdAt);
  const minutes = Math.floor((now - at) / 60_000);
  if (!Number.isFinite(at) || minutes < LATE_MINUTES) return text;
  return `[Sent ${minutes} min ago.] ${text}`;
}
