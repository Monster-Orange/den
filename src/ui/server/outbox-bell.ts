import type { AgentsResolved } from "../../agents/deps-cli.js";
import { notificationDeps } from "../../notifications/notification-service.js";
import { failedBell } from "../../outbox/bell.js";
import { onOutboxFailed, startOutbox } from "../../outbox/shared.js";
import { readRecord } from "../../shared/agents/records.js";

export const startOutboxWithBell = (resolve: () => AgentsResolved, home?: string): void => {
  onOutboxFailed((d, agent, msg) =>
    failedBell(agent, msg, { store: notificationDeps().store, recOf: (id) => readRecord(d.stateDir(), id) }),
  );
  startOutbox(resolve, home);
};
