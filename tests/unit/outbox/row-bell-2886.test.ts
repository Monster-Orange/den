import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { notificationDeps } from "../../../src/notifications/notification-service.js";
import { failedBell } from "../../../src/outbox/bell.js";
import type { OutboxMsg } from "../../../src/outbox/outbox.js";
import { messagesOf, rowMessages } from "../../../src/outbox/row.js";
import { sharedOutbox } from "../../../src/outbox/shared.js";
import { startOutboxWithBell } from "../../../src/ui/server/outbox-bell.js";
import { cannotResumeWords } from "../../../src/shared/agents/cannot-resume.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";

const msg = (over: Partial<OutboxMsg>): OutboxMsg => ({
  id: "m1",
  text: "hello",
  sender: { kind: "person" },
  state: "waiting",
  handovers: 0,
  createdAt: 1,
  ...over,
});

describe("what an agent's row says about its messages (issue 2886)", () => {
  it("says nothing when every message was delivered", () => {
    expect(messagesOf([msg({ state: "delivered", settledAt: 2 })])).toBe(
      undefined,
    );
    expect(messagesOf([])).toBe(undefined);
  });

  it("counts waiting and handed messages as waiting", () => {
    expect(
      messagesOf([msg({ id: "a" }), msg({ id: "b", state: "handed" })]),
    ).toEqual({ waiting: 2 });
  });

  it("names the newest failure, and drops it once a later message arrives", () => {
    const failed = [
      msg({ id: "a", state: "failed", reason: "no-route", settledAt: 5 }),
      msg({ id: "b", state: "failed", reason: "expired", settledAt: 9 }),
      msg({ id: "c", createdAt: 3 }),
    ];
    expect(messagesOf(failed)).toEqual({
      waiting: 1,
      failed: { n: 2, reason: "expired" },
    });
    expect(
      messagesOf([...failed, msg({ state: "delivered", settledAt: 10 })]),
    ).toEqual({ waiting: 1 });
  });

  it.each(["taken-back", "declined"])(
    "a %s message is the person's own choice, not a failure",
    (reason) => {
      expect(messagesOf([msg({ state: "failed", reason, settledAt: 2 })])).toBe(
        undefined,
      );
    },
  );

  it("names the runtime Den can't find, for an agent that can't be resumed", () => {
    expect(
      messagesOf([
        msg({
          state: "failed",
          reason: "no-route",
          detail: cannotResumeWords("Claude Code"),
          settledAt: 2,
        }),
      ]),
    ).toEqual({
      failed: { n: 1, reason: "cannot-resume", runtime: "Claude Code" },
    });
  });

  it("says sent-not-confirmed only for the newest message", () => {
    const old = msg({ id: "a", state: "sent-not-confirmed", createdAt: 1 });
    expect(messagesOf([old])).toEqual({ unconfirmed: true });
    expect(
      messagesOf([
        old,
        msg({ id: "b", state: "delivered", createdAt: 2, settledAt: 3 }),
      ]),
    ).toBe(undefined);
  });
});

describe("which failed messages ring the bell (issue 2886)", () => {
  const rung = (over: Partial<OutboxMsg>) => {
    const added: unknown[] = [];
    failedBell(
      "builder-1",
      msg({ state: "failed", reason: "expired", ...over }),
      {
        store: { add: (n) => (added.push(n), null) },
        recOf: () => ({ displayName: "builder", workspace: "den" }) as never,
      },
    );
    return added;
  };

  it("names the agent, who sent it, its first words and why", () => {
    expect(rung({ text: "Review is approved" })[0]).toMatchObject({
      kind: "waiting",
      subject: "record:message-failed:builder-1:m1",
      scope: "workspace/den",
      msg: {
        key: "bell.m.msgFailed",
        vars: {
          name: "builder",
          from: "person",
          preview: "Review is approved",
          reason: "expired",
        },
      },
    });
    expect(rung({ sender: { kind: "hub" } })[0]).toMatchObject({
      msg: { vars: { from: "hub" } },
    });
  });

  it("tells the bell which runtime is missing", () => {
    expect(
      rung({ reason: "no-route", detail: cannotResumeWords("Codex") })[0],
    ).toMatchObject({
      msg: { vars: { reason: "cannot-resume", runtime: "Codex" } },
    });
  });

  it.each(["agent", "den"] as const)("stays quiet for a %s message", (kind) => {
    const sender =
      kind === "agent"
        ? { kind, name: "den-worker-9" }
        : { kind: "den" as const };
    expect(rung({ sender })).toEqual([]);
  });

  it.each(["taken-back", "declined", "agent-removed"])(
    "stays quiet when there is nothing to do (%s)",
    (reason) => {
      expect(rung({ reason })).toEqual([]);
    },
  );

  it.each([
    "expired",
    "could-not-confirm",
    "no-route",
    "agent-replaced",
    "agent-not-resumable",
  ])("rings for %s", (reason) => {
    expect(rung({ reason })).toHaveLength(1);
  });
});

describe("a den-claude agent's failed message reaches its row and the bell (issue 2886)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rb2886-"));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("through the shared outbox", async () => {
    fs.mkdirSync(path.join(dir, "agents"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "agents", "rowbell-1.json"),
      JSON.stringify({
        id: "rowbell-1",
        recordId: "r1",
        workspace: "den",
        runtime: "den-claude",
        resumeToken: "tok-rowbell-1",
        session: { backend: "den-pty", id: "s-rowbell-1" },
        sessionName: "acme-den:rowbell-1",
      }),
    );
    const d = {
      stateDir: () => dir,
      connectExisting: async () => null,
    } as unknown as AgentsResolved;
    startOutboxWithBell(() => d, dir);
    const outbox = sharedOutbox(d, dir);
    outbox.send(
      "rowbell-1",
      "please merge",
      { kind: "person" },
      {
        expiresAt: 1,
      },
    );
    await outbox.tick("rowbell-1");

    expect(rowMessages(dir)("rowbell-1")).toEqual({
      failed: { n: 1, reason: "expired" },
    });
    const rows = listedSessions(
      [],
      {
        stateDir: () => dir,
        dist: () => "acme",
        activeWorkspaces: () => ["den"],
      },
      undefined,
      null,
    );
    expect(rows.find((r) => r.agent === "rowbell-1")?.messages).toEqual({
      failed: { n: 1, reason: "expired" },
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(
      notificationDeps()
        .store.list()
        .filter((n) => n.subject.startsWith("record:message-failed:rowbell-1:"))
        .map((n) => n.msg?.vars),
    ).toEqual([
      expect.objectContaining({ reason: "expired", preview: "please merge" }),
    ]);
  });
});
