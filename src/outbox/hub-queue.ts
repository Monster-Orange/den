import * as fs from "node:fs";
import * as path from "node:path";
import {
  cannotResumeWords,
  runtimeName,
} from "../shared/agents/cannot-resume.js";
import { readRecord } from "../shared/agents/records.js";
import { DEFAULT_KEEP_SETTLED_MS, type OutboxMsg } from "./outbox.js";
import { readWhenChanged } from "./stamped-read.js";

export const seenDeliveriesFile = (stateDir: string): string =>
  path.join(stateDir, "hub", "deliveries-seen.json");

type Saved = {
  id?: unknown;
  created_at?: unknown;
  instance?: unknown;
  why?: unknown;
  at?: unknown;
};
type Held = {
  queue?: Record<string, Saved[]>;
  gone?: (Saved & { agent?: unknown })[];
};

const parseHeldFile = (file: string): Held => {
  try {
    return (
      (JSON.parse(fs.readFileSync(file, "utf-8")) as { held?: Held }).held ?? {}
    );
  } catch {
    return {};
  }
};

export const heldAt = readWhenChanged(parseHeldFile, {});

const isStillAbout = (g: Saved, recordId: string | undefined): boolean =>
  g.why === "cannot_resume" &&
  typeof g.at === "number" &&
  Date.now() - g.at < DEFAULT_KEEP_SETTLED_MS &&
  typeof g.instance === "string" &&
  g.instance.split("|")[0] === (recordId ?? "");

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
    const rec = held.gone?.length ? readRecord(stateDir, agent) : null;
    const gone = (held.gone ?? [])
      .filter((g) => rec && g.agent === agent && isStillAbout(g, rec.recordId))
      .map((g) =>
        message(String(g.id), g.at as number, {
          state: "failed",
          reason: "no-route",
          detail: cannotResumeWords(runtimeName(rec!)),
          settledAt: g.at as number,
        }),
      );
    return [...waiting, ...gone];
  };
};
