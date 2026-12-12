import { redactSecrets } from "../secrets/redact.js";
import { screenText } from "../shared/agents/trust-prompt.js";
import type { Notification } from "./notifications.js";

export const SAMPLE_MAX = 4000;
export const SAMPLES_MAX = 5;

export const sampleOf = (output: string): string =>
  redactSecrets(screenText(output)).slice(-SAMPLE_MAX);

export const withoutScreens = (
  items: readonly Notification[],
): Notification[] =>
  items.map((n) =>
    n.links
      ? { ...n, links: n.links.map(({ href, label }) => ({ href, label })) }
      : n,
  );
