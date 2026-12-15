import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "../shared/atomic-write.js";
import type { OutboxState, OutboxStore } from "./outbox.js";

export const fileStore = (path: string): OutboxStore => ({
  load(): OutboxState {
    if (!existsSync(path)) return {};
    try {
      return JSON.parse(readFileSync(path, "utf8")) as OutboxState;
    } catch {
      return {};
    }
  },
  save(state: OutboxState): void {
    writeFileAtomic(path, JSON.stringify(state), { mode: 0o600 });
  },
});
