import { bellHeldForWords, busyReasonOf } from "../../agents/agent-ops.js";
import type { AgentsResolved } from "../../agents/deps-cli.js";
import { notificationDeps } from "../../notifications/notification-service.js";
import { readHubConfig } from "../../hub-link/hub.js";
import { failedBell, waitingBell } from "../../outbox/bell.js";
import {
  onOutboxFailed,
  onOutboxRefused,
  startOutbox as startPlainOutbox,
} from "../../outbox/shared.js";
import { readRecord } from "../../shared/agents/records.js";

export const startOutbox = (
  resolve: () => AgentsResolved,
  home?: string,
): void => {
  onOutboxFailed((d, agent, msg) =>
    failedBell(agent, msg, {
      store: notificationDeps().store,
      recOf: (id) => readRecord(d.stateDir(), id),
    }),
  );
  onOutboxRefused((d, agent, waiting) =>
    waitingBell(agent, waiting, {
      store: notificationDeps().store,
      recOf: (id) => readRecord(d.stateDir(), id),
      now: Date.now(),
      quiet:
        busyReasonOf(agent) === "turn" ||
        bellHeldForWords(agent, Date.now()) ||
        !!readRecord(d.stateDir(), agent)?.stoppedAt,
      afterMs: waiting.length
        ? (readHubConfig()?.deliveryHeldNoteSeconds ?? 60) * 1000
        : 0,
    }),
  );
  startPlainOutbox(resolve, home);
};
