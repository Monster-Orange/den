import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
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
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    renameSync(tmp, path);
  },
});
