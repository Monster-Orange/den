import { stripVTControlCharacters } from "node:util";
import { redactSecrets } from "../../shared/redact.js";
import { maskSecretValues } from "../../shared/secret-values.js";


export interface LogEntry {
  ts: string;
  kind: string;
  text: string;
  actor?: string;
}

export function createLogRing(max: number) {
  const ring: LogEntry[] = [];
  const subscribers = new Set<(e: LogEntry) => void>();
  return {
    push(kind: string, text: string, actor?: string): void {
      const entry: LogEntry = {
        ts: new Date().toISOString(),
        kind,
        text: maskSecretValues(redactSecrets(stripVTControlCharacters(text))),
        ...(actor ? { actor } : {}),
      };
      ring.push(entry);
      if (ring.length > max) ring.shift();
      for (const sub of subscribers) {
        try {
          sub(entry);
        } catch {
          /* empty */
        }
      }
    },
    history: (): LogEntry[] => ring.slice(),
    subscribe(fn: (e: LogEntry) => void): () => void {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
  };
}
