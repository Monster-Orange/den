import { ADDRESS_SETTINGS_LINK, type OnboardCheck } from "./doctor-onboard.js";
import type { WebUrl } from "../edge/web-url.js";
import { pushContact } from "../notifications/push-contact.js";

export function pushContactLines(
  w: WebUrl | null,
  title: string,
  cli: string,
  subscriptions?: number,
): { lines: string[]; check: OnboardCheck } {
  const c = pushContact(w?.url);
  const facts = {
    contact: c.accepted ? ("https" as const) : ("mailto" as const),
    subject: c.subject,
  };
  if (!c.accepted && subscriptions === 0) {
    const detail = `no phone has push alerts on yet. When one does, it needs an https address: Settings › Den's address (${ADDRESS_SETTINGS_LINK})`;
    return {
      lines: ["", `${title} doctor: Push alerts`, "", `  push  ℹ  ${detail}`],
      check: {
        id: "push_contact",
        status: "ok",
        detail,
        code: "no_subscriptions",
        ...facts,
      },
    };
  }
  const detail = c.accepted
    ? `push services are given ${c.subject} as the contact`
    : `push alerts may not reach phones: with no https address, push services are given ${c.subject} as the contact, and some refuse it. Set one in Settings › Den's address (${ADDRESS_SETTINGS_LINK}), or run \`${cli} web url https://<address>\``;
  return {
    lines: [
      "",
      `${title} doctor: Push alerts`,
      "",
      `  push  ${c.accepted ? "✓" : "⚠"}  ${detail}`,
    ],
    check: {
      id: "push_contact",
      status: c.accepted ? "ok" : "warn",
      detail,
      code: c.accepted ? "https_contact" : "mailto_fallback",
      ...facts,
      ...(c.accepted ? {} : { settings: ADDRESS_SETTINGS_LINK }),
    },
  };
}
