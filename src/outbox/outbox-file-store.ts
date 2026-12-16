import { existsSync, readFileSync, renameSync } from "node:fs";
import { writeFileAtomic } from "../shared/atomic-write.js";
import type { LedgerStore, OutboxState, OutboxStore } from "./outbox.js";

const jsonFile = <T extends object>(path: string, onDamaged: (keptAs: string) => void) => ({
  load(): T {
    if (!existsSync(path)) return {} as T;
    try {
      return JSON.parse(readFileSync(path, "utf8")) as T;
    } catch {
      const keptAs = `${path}.damaged-${Date.now()}`;
      renameSync(path, keptAs);
      onDamaged(keptAs);
      return {} as T;
    }
  },
  save(value: T): void {
    writeFileAtomic(path, JSON.stringify(value), { mode: 0o600 });
  },
});

export const fileStore = (
  path: string,
  onDamaged: (keptAs: string) => void = () => undefined,
): OutboxStore => jsonFile<OutboxState>(path, onDamaged);

export const fileLedger = (
  path: string,
  onDamaged: (keptAs: string) => void = () => undefined,
): LedgerStore => jsonFile<ReturnType<LedgerStore["load"]>>(path, onDamaged);
