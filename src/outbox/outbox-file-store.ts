import { existsSync, readFileSync, renameSync } from "node:fs";
import { writeFileAtomic } from "../shared/atomic-write.js";
import type { OutboxState, OutboxStore } from "./outbox.js";

export const fileStore = (
  path: string,
  onDamaged: (keptAs: string) => void = () => undefined,
): OutboxStore => ({
  load(): OutboxState {
    if (!existsSync(path)) return {};
    try {
      return JSON.parse(readFileSync(path, "utf8")) as OutboxState;
    } catch {
      const keptAs = `${path}.damaged-${Date.now()}`;
      renameSync(path, keptAs);
      onDamaged(keptAs);
      return {};
    }
  },
  save(state: OutboxState): void {
    writeFileAtomic(path, JSON.stringify(state), { mode: 0o600 });
  },
});
