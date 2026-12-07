import { ADDRESS_SETTINGS_LINK, type OnboardCheck } from "./doctor-onboard.js";
import type { WebUrl } from "../edge/web-url.js";

export function sessionHostLines(
  w: WebUrl | null,
  works: boolean,
  title: string,
  cli: string,
  lastAnswered: string | null = null,
): { lines: string[]; check: OnboardCheck } {
  if (!w) {
    const detail = `no address yet: the Address row says what to set. Until one is set, the sign-in lives on localhost here`;
    return {
      lines: ["", `${title} doctor: Sign-in`, "", `  sign-in  ℹ  ${detail}`],
      check: { id: "signin_host", status: "ok", detail, code: "no_address" },
    };
  }
  const named = w.url.startsWith("https:") && works ? w.url : null;
  const since =
    !named && w.url.startsWith("https:") && lastAnswered
      ? `${w.url} last answered as this ${title} at ${new Date(lastAnswered).toLocaleString()}; `
      : "";
  const detail = named
    ? `the sign-in lives only on ${named}`
    : `${since}the sign-in lives on the address the browser uses (localhost here), so other apps you open on it could see the sign-in. Set up the https address: Settings › Den's address (${ADDRESS_SETTINGS_LINK}), or run \`${cli} web url https://<address>\` and \`${cli} edge up\``;
  return {
    lines: [
      "",
      `${title} doctor: Sign-in`,
      "",
      `  sign-in  ${named ? "✓" : w.url.startsWith("https:") ? "!" : "⚠"}  ${detail}`,
    ],
    check: {
      id: "signin_host",
      status: named ? "ok" : "warn",
      detail,
      code: named
        ? "https_proven"
        : w.url.startsWith("https:")
          ? "https_not_answering"
          : "not_https",
      ...(named ? {} : { settings: ADDRESS_SETTINGS_LINK }),
    },
  };
}
