import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type Route,
} from "../../../src/outbox/outbox.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";
import { cannotResumeWords } from "../../../src/shared/agents/cannot-resume.js";

describe("issue 2886: not confirmed, then the runtime goes missing", () => {
  it.each([true, false])(
    "sends the next message after the resume (socket back: %s)",
    async (socketBack) => {
      let saved: OutboxState = {};
      let now = 1_000_000;
      let n = 0;
      let up = true;
      let gone = false;
      let state: "idle" | "stopped" = "idle";
      const typed: string[] = [];
      const sent: string[] = [];
      const socket: Route = {
        id: "socket",
        canConfirm: true,
        together: true,
        available: async () => up,
        ready: async () => true,
        handOver: async (_a, id) => (sent.push(id), { ok: true }),
        seen: async () => false,
        restarted: async () => false,
      };
      const outbox = createOutbox({
        store: {
          load: () => structuredClone(saved),
          save: (next) => void (saved = structuredClone(next)),
        },
        now: () => now,
        newId: () => `m${++n}`,
        routes: [
          socket,
          typingRoute({
            state: async () => state,
            hasDraft: () => false,
            type: async (_a, text) => !!typed.push(text),
            resumable: async () => !gone,
            cannotResume: async () =>
              gone ? cannotResumeWords("Claude Code") : undefined,
          }),
        ],
      });
      const later = async (ms: number) => {
        now += ms;
        await outbox.tick("a");
      };

      outbox.send("a", "one", { kind: "den" });
      await outbox.tick("a");
      up = false;
      state = "stopped";
      await later(121_000);
      gone = true;
      await later(121_000);

      gone = false;
      state = "idle";
      up = socketBack;
      now += 20_000;
      const id = outbox.send("a", "again", { kind: "den" });
      await outbox.tick("a");

      expect(outbox.status("a").find((m) => m.id === id)!.state).not.toBe(
        "failed",
      );
      const landed = socketBack
        ? sent.includes(id)
        : typed.some((text) => text.includes("again"));
      expect(landed).toBe(true);
    },
  );
});
