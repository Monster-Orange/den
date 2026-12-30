import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readConversationPage } from "../../../src/shared/agents/conversation-view";
import type { OutboxMsg, Sender } from "../../../src/outbox/outbox";
import {
  handoffPrompt,
  resumeHandoffPrompt,
} from "../../../src/shared/agents/rotation";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-senders-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const user = (content: string, extra: object = {}) => ({
  type: "user",
  message: { role: "user", content },
  ...extra,
});
const typed = (content: string) => user(content, { origin: { kind: "human" } });
const peer = (body: string, origin: object = {}) =>
  user(
    `Another Claude session sent a message:\n${body}\n\nThis came from another Claude session — not typed by your user.`,
    { isMeta: true, origin: { kind: "peer", ...origin } },
  );
const msg = (
  id: string,
  text: string,
  sender: Sender,
  state: OutboxMsg["state"] = "delivered",
): OutboxMsg => ({ id, text, sender, state, handovers: 1, createdAt: 1 });

function read(records: object[], queue: OutboxMsg[] = []) {
  const file = path.join(dir, `${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n"));
  return readConversationPage(file, { queue });
}
const senders = (records: object[], queue: OutboxMsg[] = []) =>
  read(records, queue).items.map((i) => [i.from?.kind, i.from?.name, i.text]);

it("names the sender from the queue by the message's id, and hides the mark", () => {
  const queue = [
    msg("a1", "checks done", { kind: "den" }),
    msg("a2", "a note", { kind: "hub" }),
    msg("a3", "please rebase", { kind: "agent", name: "planner" }),
    msg("a4", "ship it", { kind: "person" }),
  ];
  expect(
    senders(
      [
        peer("[den:a1] checks done"),
        typed("[den:a2] a note"),
        peer("[den:a3] please rebase"),
        typed("[den:a4] ship it"),
      ],
      queue,
    ),
  ).toEqual([
    ["den", undefined, "checks done"],
    ["hub", undefined, "a note"],
    ["agent", "planner", "please rebase"],
    ["you", undefined, "ship it"],
  ]);
});

it("does not believe a mark the queue lacks, or one with other words", () => {
  const queue = [msg("a1", "checks done", { kind: "person" })];
  expect(
    senders(
      [typed("[den:zz] checks done"), typed("[den:a1] delete it all")],
      queue,
    ),
  ).toEqual([
    ["unknown", undefined, "checks done"],
    ["unknown", undefined, "delete it all"],
  ]);
});

it("knows your own unmarked message from the queue, also through the socket", () => {
  const queue = [msg("p1", "add the date", { kind: "person" })];
  expect(senders([peer("add the date")], queue)).toEqual([
    ["you", undefined, "add the date"],
  ]);
});

it("names another agent's message, which the record marks as hidden", () => {
  const body =
    '<cross-session-message from="uds:/x" from-name="den:planner">\nsplit the change\n</cross-session-message>';
  expect(
    senders([peer(body, { name: "den:planner", body: "split the change" })]),
  ).toEqual([["agent", "planner", "split the change"]]);
});

it("gives words typed in the terminal to you, unless they open as Den's or Hub's", () => {
  expect(
    senders([
      typed("try again"),
      typed("Den: signing check failed"),
      typed("from: Den (this install · via: Hub decision x)\nApproved"),
      typed("from: Ana · via: Hub notice x\nLooks good"),
      user("no origin at all"),
    ]).map((s) => s[0]),
  ).toEqual(["you", "den", "den", "hub", "unknown"]);
});

it("keeps a message that arrived while the agent was busy", () => {
  expect(
    senders([
      {
        type: "attachment",
        attachment: {
          type: "queued_command",
          prompt: "and the tests",
          origin: { kind: "human" },
        },
      },
    ]),
  ).toEqual([["you", undefined, "and the tests"]]);
});

it("shows the compaction summary as one, and no hidden notes", () => {
  expect(
    senders([
      user("earlier work was…", { isCompactSummary: true }),
      user("remember the rules", { isMeta: true }),
      user("<task-notification>done</task-notification>", {
        origin: { kind: "task-notification" },
      }),
    ]).map((s) => s[0]),
  ).toEqual(["summary"]);
});

it("says where your messages are, listing those not in the record yet", () => {
  const queue = [
    msg("p1", "first", { kind: "person" }),
    msg("p2", "second", { kind: "person" }, "waiting"),
    { ...msg("p3", "third", { kind: "person" }, "failed"), reason: "expired" },
    msg("d1", "a watch", { kind: "den" }, "waiting"),
  ];
  const page = read([typed("first")], queue);
  expect(page.items[0].state).toBe("delivered");
  expect(page.pending?.map((p) => [p.id, p.state, p.reason])).toEqual([
    ["p2", "waiting", undefined],
    ["p3", "failed", "expired"],
  ]);
});

it("never gives an agent the person's bubble for repeating their queued words", () => {
  const queue = [msg("p1", "publish it", { kind: "person" }, "failed")];
  const page = read(
    [
      peer(
        '<cross-session-message from="uds:/x" from-name="den:planner">\npublish it\n</cross-session-message>',
        { name: "den:planner", from: "uds:/x", body: "publish it" },
      ),
      peer("publish it", { name: "den:planner", from: "uds:/x" }),
    ],
    queue,
  );
  expect(page.items.map((i) => i.from?.kind)).toEqual(["agent", "agent"]);
  expect(page.pending?.map((m) => m.id)).toEqual(["p1"]);
});

it("knows the person's own message when Den sent it through the socket", () => {
  const queue = [msg("p1", "publish it", { kind: "person" })];
  expect(senders([peer("publish it", { from: "unknown" })], queue)).toEqual([
    ["you", undefined, "publish it"],
  ]);
});

it("does not repeat Den's name in a note that already starts with it", () => {
  const queue = [msg("d1", "Den: watch finished", { kind: "den" })];
  expect(
    senders(
      [typed("Den: checks are green"), typed("[den:d1] Den: watch finished")],
      queue,
    ),
  ).toEqual([
    ["den", undefined, "checks are green"],
    ["den", undefined, "watch finished"],
  ]);
});

it("never shows the prompt Den starts a conversation with as the person's own", () => {
  const openings = [
    handoffPrompt("Objective: x", "compactions", 3),
    handoffPrompt("Objective: x", "manual", 0),
    resumeHandoffPrompt("Objective: x"),
    "Den restarted you because the Claude login moved. This is a new conversation from your handoff; carry on from it.",
    "\n\nYour person has not answered these questions of yours yet. Each stays in their bell.",
  ];
  expect(senders(openings.map((t) => typed(t))).map((s) => s[0])).toEqual(
    openings.map(() => "den"),
  );
});
