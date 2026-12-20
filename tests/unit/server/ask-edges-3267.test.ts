import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import {
  isOpenAsk,
  MAX_NOTIFICATIONS,
  NotificationStore,
} from "../../../src/notifications/notifications";
import { Attention } from "../../../src/notifications/attention";
import { typedAs } from "../../../src/sessions/sends-line";

const FIRST = "A or B?";
const SECOND = "C or D?";
let dir = "";
let clock = 0;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-edges-"));
  clock = Date.parse("2026-01-02T03:04:05.000Z");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function mk() {
  const alerts: string[] = [];
  const store = new NotificationStore(dir, () => new Date(clock));
  const a = new Attention({
    store,
    outputMark: async () => "m",
    nameOf: () => "Builder",
    now: () => clock,
    hooked: () => true,
    alert: (n) => alerts.push(n.why),
  });
  return { store, a, alerts };
}

const say = async (a: Attention, text: string, dialog?: boolean) => {
  await a.event("ag-1", "web", {
    event: "waiting",
    why: "asked",
    text,
    ...(dialog ? { dialog } : {}),
  });
  clock += 20_000;
};
const permission = async (a: Attention) => {
  await a.event("ag-1", "web", {
    event: "waiting",
    why: "permission",
    hooked: true,
    what: "Bash",
  });
  clock += 20_000;
};
const asks = (store: NotificationStore) =>
  store
    .list()
    .filter(isOpenAsk)
    .map((n) => n.msg?.vars.text)
    .sort();

describe("issue 3267: edges of an open question", () => {
  it("newer notes don't push it out of the store", async () => {
    const { store, a } = mk();
    await say(a, FIRST);
    for (let i = 0; i < MAX_NOTIFICATIONS + 5; i++)
      store.add({
        kind: "finished",
        subject: `record:r${i}`,
        scope: "all",
        text: "n",
      });
    expect(asks(store)).toEqual([FIRST]);
    expect(store.list()).toHaveLength(MAX_NOTIFICATIONS);
  }, 60_000);

  it("a second question doesn't replace an unread first one", async () => {
    const { store, a } = mk();
    await say(a, FIRST);
    await say(a, SECOND);
    await say(a, SECOND);
    expect(asks(store)).toEqual([FIRST, SECOND]);
  });

  it.each([
    ["Escape", "\u001b"],
    ["a digit", "3"],
  ])(
    "denying a permission prompt with %s doesn't swallow the answer",
    async (_n, key) => {
      const { store, a } = mk();
      await say(a, FIRST);
      await permission(a);
      a.typed("ag-1", ...typedAs(Buffer.from(key)));
      a.typed("ag-1", ...typedAs(Buffer.from("\r")));
      expect(asks(store)).toEqual([]);
    },
  );

  it("denying with arrow and Enter swallows that Enter only", async () => {
    const { store, a } = mk();
    await say(a, FIRST);
    await permission(a);
    a.typed("ag-1", ...typedAs(Buffer.from("\u001b[B")));
    a.typed("ag-1", ...typedAs(Buffer.from("\r")));
    expect(asks(store)).toEqual([FIRST]);
    a.typed("ag-1", ...typedAs(Buffer.from("\r")));
    expect(asks(store)).toEqual([]);
  });

  it("one dialog reported twice in other words alerts once", async () => {
    const { a, alerts } = mk();
    await say(a, "Pick a colour?", true);
    await say(a, "Claude needs your input", true);
    expect(alerts).toEqual(["asked"]);
  });

  it("a later dialog's detail is its own text", async () => {
    const { a } = mk();
    await say(a, FIRST);
    await say(a, SECOND, true);
    expect(a.waitingDetail("ag-1")?.what).toBe(SECOND);
  });
});
