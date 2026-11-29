import {
  TROUBLE_TEXT,
  type DeliveryTrouble,
} from "../../shared/hub/hub-delivery.js";
import type { NotificationStore } from "../../shared/notifications.js";

export const HUB_COMMENTS_SUBJECT = "record:hub-comments-arriving";

export const HUB_COMMENTS_KEYS: Record<DeliveryTrouble, string> = {
  rejected: "bell.m.hubCommentsRejected",
  forbidden: "bell.m.hubCommentsForbidden",
  refused: "bell.m.hubCommentsRefused",
  unreachable: "bell.m.hubCommentsUnreachable",
  closed: "bell.m.hubCommentsClosed",
  silent: "bell.m.hubCommentsSilent",
  stale: "bell.m.hubCommentsStale",
};

export function hubCommentsBell(
  store: Pick<NotificationStore, "add" | "withdraw">,
): (reason: DeliveryTrouble | null) => void {
  let said: DeliveryTrouble | null | undefined;
  return (reason) => {
    if (reason === said) return;
    said = reason;
    if (!reason) {
      store.withdraw(HUB_COMMENTS_SUBJECT, "service");
      return;
    }
    store.add({
      kind: "service",
      subject: HUB_COMMENTS_SUBJECT,
      scope: "workspace/den-server",
      text: `Hub comments aren't arriving: ${TROUBLE_TEXT[reason]}`,
      msg: { key: HUB_COMMENTS_KEYS[reason], vars: {} },
      link: "/settings#hub",
    });
  };
}
