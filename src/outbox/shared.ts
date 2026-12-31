import * as os from "node:os";
import type { AgentsResolved } from "../agents/deps-cli.js";
import { transcriptFile } from "../shared/agents/den-claude.js";
import { isClaudeRuntime } from "../agents/screen-dialog.js";
import { readRecord } from "../shared/agents/records.js";
import { readUserConfig } from "../shared/den-config.js";
import { fileLedger, fileStore, outboxFiles } from "./outbox-file-store.js";
import { createOutbox, type OutboxMsg, type OutboxStore } from "./outbox.js";
import { recordCountId, recordCountText, recordSeenId, recordHeldId, recordQueuedId, recordQueuedText, recordTakenBackId, recordStartsAfter } from "./record-reader.js";
import { outboxRoutes } from "./routes.js";
import { locateSessionById, listsAnother, sessionListing, sessionStartedAt, type Listing } from "./session-files.js";
import { socketRouteEnabled } from "./socket-switch.js";
import { typingRoute } from "./typing-route.js";
import { noticeViaOutbox } from "./notice.js";
import { inputStateOf, typingDeps } from "./typing-deps.js";

export { outboxFiles };

export const tickOwed = async (
  store: OutboxStore,
  tick: (agent: string) => Promise<void>,
  now: () => number = Date.now,
  watchMs = 600_000,
): Promise<void> => {
  const lookingFor = (m: OutboxMsg): boolean =>
    m.handovers >= 2 && m.state !== "failed" && now() - (m.settledAt ?? m.createdAt) < watchMs;
  const owed = Object.entries(store.load())
    .filter(([, list]) => list.some((m) => m.state === "waiting" || m.state === "handed" || lookingFor(m)))
    .map(([agent]) => agent);
  await Promise.all(owed.map((agent) => tick(agent).catch(() => undefined)));
};

const TICK_MS = 5000;

type FailedHook = (d: AgentsResolved, agent: string, msg: OutboxMsg) => void;
let failedHook: FailedHook | undefined;

export const onOutboxFailed = (hook: FailedHook): void => {
  failedHook = hook;
};

type RefusedHook = (d: AgentsResolved, agent: string, waiting: OutboxMsg[]) => void;
let refusedHook: RefusedHook | undefined;

export const onOutboxRefused = (hook: RefusedHook): void => {
  refusedHook = hook;
};

const build = (d: AgentsResolved, home: string) => {
  const files = outboxFiles(d.stateDir());
  const store = fileStore(files.messages);
  const token = (agent: string): string => readRecord(d.stateDir(), agent)?.resumeToken ?? "";
  const claudeEnv = (agent: string): NodeJS.ProcessEnv => ({
    HOME: home,
    CLAUDE_CONFIG_DIR: readRecord(d.stateDir(), agent)?.claudeConfigDir ?? process.env.CLAUDE_CONFIG_DIR,
  });
  const found = new Map<string, string>();
  const transcript = (agent: string): string | null => {
    const key = token(agent);
    const file = transcriptFile(key, claudeEnv(agent));
    if (file) found.set(key, file);
    return file ?? found.get(key) ?? null;
  };
  const listed = new Map<string, { was: Listing; launch: string }>();
  const record = {
    looks: (agent: string) => {
      const rec = readRecord(d.stateDir(), agent);
      return rec !== null && rec !== undefined && isClaudeRuntime(rec.runtime) && token(agent) !== "";
    },
    restarted: async (agent: string, sinceMs: number) => sessionStartedAt(home, token(agent), claudeEnv(agent)) > sinceMs,
    hasId: async (agent: string, id: string) => recordSeenId(transcript(agent), id),
    takenBack: async (agent: string, id: string) => {
      const file = transcript(agent);
      return file ? recordTakenBackId(file, id) : false;
    },
    launch: (agent: string) => `${readRecord(d.stateDir(), agent)?.session?.id ?? ""}:${token(agent)}`,
    lost: async (agent: string, sinceMs: number) => {
      if (!record.looks(agent)) return null;
      const file = transcript(agent);
      if (file && recordStartsAfter(file, sinceMs)) return "past";
      const now = sessionListing(home, token(agent), claudeEnv(agent));
      if (now) {
        listed.set(agent, { was: now, launch: record.launch(agent) });
        return null;
      }
      const state = await inputStateOf(d, agent);
      if (state !== "idle" && state !== "busy") return null;
      const before = listed.get(agent);
      return before?.launch === record.launch(agent) && listsAnother(home, before.was, token(agent), claudeEnv(agent)) ? "moved" : "unlisted";
    },
    held: async (agent: string, id: string, sinceMs?: number) => {
      const file = transcript(agent);
      return file ? recordHeldId(file, id, sinceMs) : false;
    },
    queued: async (agent: string, id: string, sinceMs?: number) => {
      const file = transcript(agent);
      return file ? recordQueuedId(file, id, sinceMs) : false;
    },
    copies: async (agent: string, id: string) => {
      const file = transcript(agent);
      return file ? recordCountId(file, id) : 0;
    },
    countText: async (agent: string, text: string, afterMs: number) => {
      const file = transcript(agent);
      return file ? recordCountText(file, text, afterMs) : 0;
    },
    queuedText: async (agent: string, text: string, sinceMs: number) => {
      const file = transcript(agent);
      return file ? recordQueuedText(file, text, sinceMs) : 0;
    },
  };
  const lastState = new Map<string, string>();
  const stateOf = async (agent: string) => {
    const state = await inputStateOf(d, agent);
    lastState.set(agent, state);
    return state;
  };
  const outbox = createOutbox({
    store,
    ledger: fileLedger(files.ledger),
    onFailed: (agent, msg) => {
      noticeViaOutbox({
        send: (a, t, s) => outbox.send(a, t, s),
        tick: (a) => outbox.tick(a),
      })(agent, msg);
      failedHook?.(d, agent, msg);
    },
    onRefused: (agent, waiting) => refusedHook?.(d, agent, waiting),
    incarnation: (agent) => readRecord(d.stateDir(), agent)?.recordId,
    receiverState: (agent) => lastState.get(agent),
    routes: outboxRoutes({
      socketOn: () => socketRouteEnabled(readUserConfig),
      typing: typingRoute({ ...typingDeps(d), state: stateOf, record }),
      socket: {
        locate: (agent) => locateSessionById(home, token(agent), undefined, claudeEnv(agent)),
        ...record,
        running: async (agent) => {
          const state = await stateOf(agent);
          return state === "idle" || state === "busy";
        },
        idle: async (agent) => (await stateOf(agent)) === "idle",
      },
    }),
  });
  return { outbox, store };
};

type Built = ReturnType<typeof build>;
const instances = new Map<string, Built>();

export const sharedOutbox = (d: AgentsResolved, home: string = os.homedir()): Built["outbox"] => {
  const key = d.stateDir();
  let b = instances.get(key);
  if (!b) {
    const made = build(d, home);
    instances.set(key, (b = made));
    let busy = false;
    setInterval(() => {
      if (busy) return;
      busy = true;
      void tickOwed(made.store, made.outbox.tick).finally(() => void (busy = false));
    }, TICK_MS).unref();
  }
  return b.outbox;
};

export const startOutbox = (resolve: () => AgentsResolved, home: string = os.homedir()): void => {
  sharedOutbox(resolve(), home);
};
