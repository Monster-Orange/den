import * as fs from "node:fs";
import * as path from "node:path";
import {
  cannotResumeWords,
  runtimeName,
} from "../shared/agents/cannot-resume.js";
import { readRecord } from "../shared/agents/records.js";
import type { OutboxMsg } from "./outbox.js";

export const seenDeliveriesFile = (stateDir: string): string =>
  path.join(stateDir, "hub", "deliveries-seen.json");

type Saved = {
  id?: unknown;
  created_at?: unknown;
  why?: unknown;
  at?: unknown;
};
type Held = {
  queue?: Record<string, Saved[]>;
  gone?: (Saved & { agent?: unknown })[];
};

const heldAt = (file: string): Held => {
  try {
    return (
      (JSON.parse(fs.readFileSync(file, "utf-8")) as { held?: Held }).held ?? {}
    );
  } catch {
    return {};
  }
};

const message = (
  id: string,
  createdAt: number,
  over: Partial<OutboxMsg>,
): OutboxMsg => ({
  id,
  text: "",
  sender: { kind: "hub" },
  state: "waiting",
  handovers: 0,
  createdAt,
  ...over,
});

export const hubMessages = (
  stateDir: string,
): ((agent: string) => OutboxMsg[]) => {
  const held = heldAt(seenDeliveriesFile(stateDir));
  return (agent) => {
    const waiting = (held.queue?.[agent] ?? []).map((q) =>
      message(String(q.id), Date.parse(String(q.created_at)) || 0, {}),
    );
    const gone = (held.gone ?? [])
      .filter((g) => g.agent === agent && typeof g.at === "number")
      .map((g) => {
        const rec =
          g.why === "cannot_resume" ? readRecord(stateDir, agent) : null;
        return message(String(g.id), g.at as number, {
          state: "failed",
          reason: "no-route",
          detail:
            g.why === "cannot_resume"
              ? cannotResumeWords(rec ? runtimeName(rec) : undefined)
              : "agent-removed",
          settledAt: g.at as number,
        });
      });
    return [...waiting, ...gone];
  };
};
