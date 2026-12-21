import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  createOutbox,
  type OutboxState,
  type Sender,
} from "../../../src/outbox/outbox.js";
import {
  recordCountText,
  recordQueuedText,
} from "../../../src/outbox/record-reader.js";
import { socketRoute } from "../../../src/outbox/socket-route.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wrap3203-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

type Shape = "wrapped" | "midTurn";
const RECORDED = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "../../fixtures/outbox/person-line-3203.json"),
    "utf-8",
  ),
) as Record<Shape, Record<string, unknown>>;

const recorded = (shape: Shape, text: string) =>
  JSON.stringify(RECORDED[shape]).replace(
    "{{TEXT}}",
    JSON.stringify(text).slice(1, -1),
  );

let n = 0;
const file = (...lines: string[]) => {
  const f = path.join(dir, `${++n}.jsonl`);
  fs.writeFileSync(f, lines.join("\n"));
  return f;
};
const count = (text: string, ...lines: string[]) =>
  recordCountText(file(...lines), text, 0);

const SAID = "please rebase\nand push";

describe("issue 3203: a person's line in the record as Claude Code writes it", () => {
  it.each(["wrapped", "midTurn"] as const)("counts the %s record", (shape) => {
    expect(count(SAID, recorded(shape, SAID))).toBe(1);
  });

  it.each(["wrapped", "midTurn"] as const)(
    "counts two %s records as two",
    (shape) => {
      expect(count(SAID, recorded(shape, SAID), recorded(shape, SAID))).toBe(2);
    },
  );

  it.each(["wrapped", "midTurn"] as const)(
    "does not count a shorter line inside a longer one (%s)",
    (shape) => {
      expect(count("please rebase", recorded(shape, SAID))).toBe(0);
      expect(count("and push", recorded(shape, SAID))).toBe(0);
    },
  );

  it("does not count a quote of the line in another message", () => {
    const quote = `you wrote: ${SAID}`;
    const whole = `Another Claude session sent a message:\n${SAID}`;
    for (const shape of ["wrapped", "midTurn"] as const) {
      expect(count(SAID, recorded(shape, quote))).toBe(0);
      expect(count(SAID, recorded(shape, whole))).toBe(0);
    }
  });

  it("does not cut a longer line at its own copy of the note", () => {
    const longer = `${SAID}\n\nThis came from another Claude session, so I asked`;
    expect(count(SAID, recorded("wrapped", longer))).toBe(0);
    expect(count(longer, recorded("wrapped", longer))).toBe(1);
  });

  it("does not unwrap a line that did not arrive over the socket", () => {
    for (const shape of ["wrapped", "midTurn"] as const) {
      const o = JSON.parse(recorded(shape, SAID));
      delete o.origin;
      if (o.attachment) delete o.attachment.origin;
      expect(count(SAID, JSON.stringify(o))).toBe(0);
    }
  });
});

describe("issue 3203: the message shows delivered only once the agent read it", () => {
  const rig = () => {
    let at = Date.parse("2026-12-18T10:00:00.000Z");
    let saved: OutboxState = {};
    const record = file();
    const socket = socketRoute({
      locate: () => ({ path: "", key: "", startedAt: 0 }) as never,
      hasId: async () => false,
      running: async () => true,
      countText: async (_a, text, afterMs) =>
        recordCountText(record, text, afterMs),
    });
    const outbox = createOutbox({
      store: {
        load: () => structuredClone(saved),
        save: (s: OutboxState) => void (saved = structuredClone(s)),
      },
      routes: [{ ...socket, handOver: async () => ({ ok: true }) }],
      now: () => at,
      newId: () => `m${++n}`,
    });
    const person: Sender = { kind: "person" };
    return {
      send: (text: string) => outbox.send("a1", text, person),
      tick: async () => {
        at += 1000;
        await outbox.tick("a1");
      },
      read: (shape: Shape, text: string) =>
        fs.appendFileSync(record, `${recorded(shape, text)}\n`),
      states: () => outbox.status("a1").map((m) => m.state),
    };
  };

  it.each(["wrapped", "midTurn"] as const)(
    "%s: the same words twice are delivered one for each record",
    async (shape) => {
      const r = rig();
      r.send(SAID);
      r.send(SAID);
      await r.tick();
      expect(r.states()).toEqual(["handed", "waiting"]);
      r.read(shape, SAID);
      await r.tick();
      await r.tick();
      await r.tick();
      expect(r.states()).toEqual(["delivered", "handed"]);
      r.read(shape, SAID);
      await r.tick();
      expect(r.states()).toEqual(["delivered", "delivered"]);
    },
  );
});

const queued = (
  operation: string,
  content?: string,
  timestamp = "2026-12-18T10:00:05.000Z",
) =>
  JSON.stringify({ type: "queue-operation", operation, timestamp, content });

describe("issue 3203: a line the record shows queued waits for the agent", () => {
  const MINUTES = 60_000;
  const rig = () => {
    let at = Date.parse("2026-12-18T10:00:00.000Z");
    let saved: OutboxState = {};
    let startedAt = 0;
    const record = file();
    const socket = socketRoute({
      locate: () => ({ path: "", key: "", startedAt }) as never,
      hasId: async () => false,
      running: async () => true,
      countText: async (_a, text, afterMs) =>
        recordCountText(record, text, afterMs),
      queuedText: async (_a, text, sinceMs) =>
        recordQueuedText(record, text, sinceMs),
    });
    const outbox = createOutbox({
      store: {
        load: () => structuredClone(saved),
        save: (s: OutboxState) => void (saved = structuredClone(s)),
      },
      routes: [{ ...socket, handOver: async () => ({ ok: true }) }],
      now: () => at,
      newId: () => `m${++n}`,
    });
    return {
      send: () => outbox.send("a1", SAID, { kind: "person" }),
      tick: async (ms = 1000) => {
        at += ms;
        await outbox.tick("a1");
      },
      write: (line: string) => fs.appendFileSync(record, `${line}\n`),
      restart: () => void (startedAt = at + 1),
      states: () => outbox.status("a1").map((m) => m.state),
    };
  };

  it("stays handed however long, and is delivered when the agent takes it", async () => {
    const r = rig();
    r.send();
    await r.tick();
    r.write(queued("enqueue", SAID));
    await r.tick(45 * MINUTES);
    expect(r.states()).toEqual(["handed"]);
    r.write(queued("remove", SAID));
    r.write(recorded("midTurn", SAID).replaceAll("10:00:10", "10:45:00"));
    await r.tick();
    expect(r.states()).toEqual(["delivered"]);
  });

  it.each([
    ["the person pulled it back", [queued("popAll", SAID)]],
    ["another text is queued", []],
  ])("is not held when %s", async (_why, after) => {
    const r = rig();
    r.send();
    await r.tick();
    r.write(queued("enqueue", after.length ? SAID : `${SAID} now`));
    for (const line of after) r.write(line);
    await r.tick(3 * MINUTES);
    expect(r.states()).toEqual(["sent-not-confirmed"]);
  });

  it("is not held once the session that queued it has restarted", async () => {
    const r = rig();
    r.send();
    await r.tick();
    r.write(queued("enqueue", SAID));
    r.restart();
    await r.tick(3 * MINUTES);
    expect(r.states()).toEqual(["sent-not-confirmed"]);
  });

  it.each(["dequeue", "remove"])(
    "lets go after a %s with no line Den knows, and sends the next message",
    async (operation) => {
      const r = rig();
      r.send();
      await r.tick();
      r.write(queued("enqueue", SAID));
      await r.tick(45 * MINUTES);
      r.send();
      r.write(queued(operation, operation === "remove" ? SAID : undefined));
      await r.tick();
      expect(r.states()).toEqual(["handed", "waiting"]);
      await r.tick(3 * MINUTES);
      await r.tick();
      expect(r.states()).toEqual(["sent-not-confirmed", "handed"]);
    },
  );

  it("takes a dequeue for the oldest queued line, not this one", async () => {
    const r = rig();
    r.send();
    await r.tick();
    r.write(queued("enqueue", "a task finished"));
    r.write(queued("enqueue", SAID));
    r.write(queued("dequeue"));
    await r.tick(45 * MINUTES);
    expect(r.states()).toEqual(["handed"]);
  });

  it("does not count the same words queued before the handover", async () => {
    const r = rig();
    r.write(queued("enqueue", SAID, "2026-12-18T09:00:00.000Z"));
    r.send();
    await r.tick();
    await r.tick(3 * MINUTES);
    expect(r.states()).toEqual(["sent-not-confirmed"]);
  });

  it("holds the second of the same words after the first was taken", async () => {
    const r = rig();
    r.send();
    await r.tick();
    r.write(queued("enqueue", SAID));
    r.write(queued("dequeue"));
    r.write(recorded("wrapped", SAID));
    await r.tick();
    await r.tick(5 * MINUTES);
    r.send();
    await r.tick();
    r.write(queued("enqueue", SAID, "2026-12-18T10:05:30.000Z"));
    await r.tick(45 * MINUTES);
    expect(r.states()).toEqual(["delivered", "handed"]);
  });

  it("takes a remove for the line with the same words, not the oldest", async () => {
    const r = rig();
    r.send();
    await r.tick();
    r.write(queued("enqueue", "a task finished"));
    r.write(queued("enqueue", SAID));
    r.write(queued("remove", SAID));
    await r.tick(3 * MINUTES);
    expect(r.states()).toEqual(["sent-not-confirmed"]);
  });

  const FILLER = `${JSON.stringify({ type: "assistant", text: "x".repeat(1000) })}\n`.repeat(3000);

  it("finds the queued line however much the agent wrote after it", async () => {
    const r = rig();
    r.send();
    await r.tick();
    r.write(queued("enqueue", SAID));
    r.write(FILLER);
    await r.tick(45 * MINUTES);
    expect(r.states()).toEqual(["handed"]);
    r.write(FILLER);
    await r.tick(45 * MINUTES);
    expect(r.states()).toEqual(["handed"]);
    r.write(queued("remove", SAID));
    await r.tick(3 * MINUTES);
    expect(r.states()).toEqual(["sent-not-confirmed"]);
  });
});
