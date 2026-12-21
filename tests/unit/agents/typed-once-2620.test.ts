import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { UNSENT_MS } from "../../../src/agents/typed-box-cli.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";
import * as fs from "fs";
import * as path from "path";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const NOTICE = "Den: the watch finished: 33 passed, 0 failed, id gw-2620";
const READY = "\x1b[2J\x1b[H> ";

async function setup() {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const pty = r.made[0];
  pty.emit(READY);
  await settle();
  const wrote: string[] = [];
  let echo = false;
  const real = pty.write.bind(pty);
  pty.write = (b: Buffer) => {
    wrote.push(b.toString());
    if (echo) real(b);
    if (b.toString() === "\r") pty.emit(`\r\n${READY}`);
  };
  const show = async (screen: string) => {
    pty.emit(screen);
    await settle();
  };
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { runtime: string; session: { id: string } };
  const send = (text = NOTICE) =>
    sendFirstInstruction(d, rec.session.id, rec.runtime, text, {
      quietMs: 0,
      maxMs: 0,
    });
  const copies = () => wrote.filter((w) => w.includes("gw-2620")).length;
  const enters = () => wrote.filter((w) => w === "\r").length;
  const turn = (v: boolean | null) => {
    const rt = getRuntime(rec.runtime)!;
    const was = rt.turnBusy;
    rt.turnBusy = () => v;
    return () => {
      rt.turnBusy = was;
    };
  };
  return {
    r,
    wrote,
    show,
    send,
    copies,
    enters,
    turn,
    echoOn: () => (echo = true),
  };
}

describe("issue 2620: a delivery is written into the input once", () => {
  it("a screen that redraws slowly: 20 tries write it once, and one Enter goes when it shows", async () => {
    const t = await setup();
    for (let i = 0; i < 20; i++) expect(await t.send()).toBe(false);
    expect([t.copies(), t.enters()]).toEqual([1, 0]);
    await t.show(`${READY}${NOTICE}`);
    expect(await t.send()).toBe(true);
    expect([t.copies(), t.enters()]).toEqual([1, 1]);
  }, 90_000);

  it("the text is in the box but not recognised: not written again", async () => {
    const t = await setup();
    expect(await t.send()).toBe(false);
    await t.show(
      `${READY}${NOTICE}\r\n${"─".repeat(40)}\r\n${"busy footer words ".repeat(12)}`,
    );
    for (let i = 0; i < 5; i++) expect(await t.send()).toBe(false);
    expect([t.copies(), t.enters()]).toEqual([1, 0]);
  }, 60_000);

  it("a different text while the screen has not redrawn: nothing written", async () => {
    const t = await setup();
    expect(await t.send()).toBe(false);
    expect(await t.send("another gw-2620 message")).toBe(false);
    expect(t.copies()).toBe(1);
  }, 60_000);

  it("never seen, then an empty prompt: not written again until the wait is over", async () => {
    const t = await setup();
    expect(await t.send()).toBe(false);
    await t.show("\x1b[2J\x1b[H⏺ Done.\r\n> ");
    t.echoOn();
    expect(await t.send()).toBe(false);
    expect(t.copies()).toBe(1);
    const later = Date.now() + UNSENT_MS + 1;
    const clock = jest.spyOn(Date, "now").mockImplementation(() => later);
    const idle = t.turn(false);
    try {
      expect(await t.send()).toBe(true);
    } finally {
      clock.mockRestore();
      idle();
    }
    expect([t.copies(), t.enters()]).toEqual([2, 1]);
  }, 60_000);

  const afterWait = async (
    t: Awaited<ReturnType<typeof setup>>,
    busy: boolean | null,
    tries: number,
  ) => {
    expect(await t.send()).toBe(false);
    await t.show(`${READY}`);
    let at = Date.now();
    const clock = jest.spyOn(Date, "now").mockImplementation(() => (at += 500));
    const reading = t.turn(busy);
    try {
      for (let i = 0; i < tries; i++) {
        at += UNSENT_MS + 1;
        await t.send();
      }
    } finally {
      clock.mockRestore();
      reading();
    }
  };

  it("the wait is over but the turn is still running: not written again", async () => {
    const t = await setup();
    await afterWait(t, true, 3);
    expect(t.copies()).toBe(1);
  }, 60_000);

  it("the wait is over and whether a turn runs is unknown: not written again", async () => {
    const t = await setup();
    await afterWait(t, null, 3);
    expect(t.copies()).toBe(1);
  }, 60_000);

  it("the wait is over again and again with no turn running: written once more, never a third time", async () => {
    const t = await setup();
    await afterWait(t, false, 4);
    expect(t.copies()).toBe(2);
  }, 60_000);

  it("an erase that does nothing: the newer text is not typed over the older one", async () => {
    const t = await setup();
    const long = `${NOTICE} ${"and more words ".repeat(30)}`;
    expect(await t.send(long)).toBe(false);
    await t.show(`${READY}${long}`);
    expect(await t.send("another gw-2620 message")).toBe(false);
    const erases = t.wrote.filter((w) => w === "\x15").length;
    expect(erases).toBeGreaterThan(0);
    expect([t.copies(), t.enters()]).toEqual([1, 0]);
  }, 60_000);
});
