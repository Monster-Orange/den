import { existsSync, readFileSync, renameSync } from "node:fs";
import * as path from "node:path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import type { LedgerStore, OutboxState, OutboxStore } from "./outbox.js";

export const outboxFiles = (stateDir: string): { messages: string; ledger: string } => ({
  messages: path.join(stateDir, "outbox.json"),
  ledger: path.join(stateDir, "outbox-ledger.json"),
});

const jsonFile = <T extends object>(file: string, onDamaged: (keptAs: string) => void) => ({
  load(): T {
    if (!existsSync(file)) return {} as T;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as T;
    } catch {
      const keptAs = `${file}.damaged-${Date.now()}`;
      renameSync(file, keptAs);
      onDamaged(keptAs);
      return {} as T;
    }
  },
  save(value: T): void {
    writeFileAtomic(file, JSON.stringify(value), { mode: 0o600 });
  },
});

export const fileStore = (
  file: string,
  onDamaged: (keptAs: string) => void = () => undefined,
): OutboxStore => jsonFile<OutboxState>(file, onDamaged);

export const fileLedger = (
  file: string,
  onDamaged: (keptAs: string) => void = () => undefined,
): LedgerStore => jsonFile<ReturnType<LedgerStore["load"]>>(file, onDamaged);
