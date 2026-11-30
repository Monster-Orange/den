import { isLoopbackName } from "../shared/web/web-url-check.js";

export const PUSH_CONTACT_FALLBACK = "mailto:alerts@localhost";

export function pushContact(webUrl: string | null | undefined): {
  subject: string;
  accepted: boolean;
} {
  try {
    const u = new URL(String(webUrl ?? ""));
    if (u.protocol === "https:" && !isLoopbackName(u.hostname))
      return { subject: u.origin, accepted: true };
  } catch {
    /* empty */
  }
  return { subject: PUSH_CONTACT_FALLBACK, accepted: false };
}
