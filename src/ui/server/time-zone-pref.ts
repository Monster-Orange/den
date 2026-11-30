
import { isTimeZone } from "../../shared/time-zone.js";

export { isTimeZone, timeZonePref } from "../../shared/time-zone.js";

export function zonePage(html: string, zone: string | null): string {
  if (!zone || !isTimeZone(zone)) return html;
  const attr = zone.replace(/[&<>"']/g, "");
  return html.replace(/<html\b/, () => `<html data-den-tz="${attr}"`);
}
