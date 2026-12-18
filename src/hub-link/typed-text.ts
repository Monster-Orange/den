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
  const age = `[Sent ${minutes} min ago.]`;
  if (!text.startsWith("from:")) return `${age} ${text}`;
  const [first, ...rest] = text.split("\n");
  return [first, age, ...rest].join("\n");
}
