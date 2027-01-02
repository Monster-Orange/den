import { notificationDeps } from "../../notifications/notification-service.js";
import { SERVER_AGENT_ID } from "../../shared/agents/server-agent.js";
import { readServerAgentConfig } from "../../shared/den-config.js";
import {
  ENGINE_PACKAGE,
  getDistRoot,
  getEngineRoot,
} from "../../shared/paths.js";
import { product } from "../../shared/product.js";
import { updateProblem } from "../../updates/den-update.js";
import type { PinStep } from "../../updates/pin-commit.js";
import { pinNeedsNoBell, selfUpdates } from "../../updates/self-update.js";
import { tellHeldAsker } from "./tell-held-asker.js";

export function installSelfUpdates(): boolean {
  return selfUpdates({
    config: readServerAgentConfig,
    problem: () =>
      updateProblem(getDistRoot(), getEngineRoot(), ENGINE_PACKAGE),
  });
}

export async function pinBellNotice(
  step: PinStep,
  held: () => Set<string>,
): Promise<void> {
  try {
    const { pinBellMessage, pinAgentLine } =
      await import("../../updates/pin-commit.js");
    const line = pinAgentLine(step, product().title);
    if (line)
      void tellHeldAsker(SERVER_AGENT_ID, line, held).catch(() => undefined);
    const m = pinBellMessage(step, product().title);
    if (!m) return;
    const store = notificationDeps().store;
    const subject = "record:den-pin";
    store.withdraw(subject, "service");
    if (pinNeedsNoBell(step, installSelfUpdates())) return;
    store.add({
      kind: "service",
      subject,
      scope: "workspace/den-server",
      text: m.text,
      msg: { key: m.key, vars: m.vars },
      link: m.link,
    });
  } catch {
    /* empty */
  }
}
