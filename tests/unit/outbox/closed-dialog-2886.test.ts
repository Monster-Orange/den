import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";
import { waitingOnPersonKind } from "../../../src/outbox/waiting-on-person.js";
import "../../../src/shared/agents/runtimes.js";

const screens = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "..", "agents", "fixtures", "dialog-closed-2886.json"),
    "utf8",
  ),
) as { open: string; escaped: string; trust: string };

async function typedOn(screen: string) {
  const typed: string[] = [];
  let saved: OutboxState = {};
  const outbox = createOutbox({
    store: {
      load: () => structuredClone(saved),
      save: (x) => void (saved = structuredClone(x)),
    },
    routes: [
      typingRoute({
        state: async () => "idle",
        hasDraft: () => false,
        waitingOnPerson: async () => waitingOnPersonKind("den-claude", screen),
        type: async (_a, text) => (typed.push(text), true),
      }),
    ],
  });
  outbox.send("s8", "hello", { kind: "person" });
  await outbox.tick("s8");
  return { typed, message: outbox.status("s8")[0]! };
}

describe("issue 2886: typing after a permission dialog is closed", () => {
  it("types the message on the screen left after Escape", async () => {
    expect((await typedOn(screens.escaped)).typed).toEqual(["hello"]);
  });

  it.each(["open", "trust"] as const)("still waits while %s", async (name) => {
    const t = await typedOn(screens[name]);
    expect(t.typed).toEqual([]);
    expect([t.message.state, t.message.detail]).toEqual([
      "waiting",
      "agent-waiting-on-person",
    ]);
  });
});
