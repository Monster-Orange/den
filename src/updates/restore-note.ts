import type { NotificationStore } from "../notifications/notifications.js";
import {
  restoreSummary,
  type RestoreResult,
} from "../projects/environment-manager/restore-on-boot.js";

export const RESTORE_NOTE_SUBJECT = "record:den-services-restored";

export function restoreNote(
  store: Pick<NotificationStore, "add">,
  r: Pick<RestoreResult, "brought" | "failedServices">,
): void {
  const s = restoreSummary(r);
  if (!s) return;
  const failed = r.failedServices
    .map((f) => `${f.address} (${f.why})`)
    .join(", ");
  const one = s.count === 1;
  const key = failed
    ? one
      ? "bell.m.serviceBackFailed"
      : "bell.m.servicesBackFailed"
    : one
      ? "bell.m.serviceBack"
      : "bell.m.servicesBack";
  store.add({
    kind: "service",
    subject: RESTORE_NOTE_SUBJECT,
    scope: "workspace/den-server",
    text: s.text,
    msg: {
      key,
      vars: failed ? { n: String(s.count), failed } : { n: String(s.count) },
    },
    link: "/services",
  });
}
