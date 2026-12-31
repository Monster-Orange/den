import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  Attention,
  deliveryHeld,
  SETTLE_MS,
  type AttentionDeps,
} from "../../../src/notifications/attention.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";

let dir = "";
let clock = 1_000_000;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "p2886-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

async function marked(screen: { empty: boolean | null }) {
  const a = new Attention({
    store: new NotificationStore(dir, () => new Date(clock)),
    outputMark: async () => "m",
    nameOf: (id: string) => id,
    now: () => clock,
    hooked: () => true,
    promptEmpty: async () => screen.empty,
  } as AttentionDeps);
  await a.event("s8", "north", {
    event: "waiting",
    why: "permission",
    text: "Claude needs your permission to use Bash",
    what: "Bash",
    hooked: true,
  });
  return a;
}
const held = (a: Attention) => deliveryHeld(a.waitingNow()).has("s8");

describe("issue 2886: a permission dialog closed with no hook and no key Den sees", () => {
  it("lets messages go once the screen shows the empty prompt", async () => {
    const screen = { empty: false as boolean | null };
    const a = await marked(screen);
    clock += SETTLE_MS;
    await a.check();
    expect(held(a)).toBe(true);
    screen.empty = true;
    await a.check();
    expect(held(a)).toBe(false);
  });

  it.each([false, null])("still holds when the screen reads %s", async (v) => {
    const a = await marked({ empty: v });
    clock += 3_600_000;
    await a.check();
    expect(held(a)).toBe(true);
  });

  it("gives a second request its own wait before reading the screen", async () => {
    const screen = { empty: false as boolean | null };
    const a = await marked(screen);
    clock += 60_000;
    await a.check();
    screen.empty = true;
    await a.event("s8", "north", {
      event: "waiting",
      why: "permission",
      text: "Claude needs your permission to use Write",
      what: "Write",
      hooked: true,
    });
    clock += SETTLE_MS - 1;
    await a.check();
    expect(held(a)).toBe(true);
    clock += 1;
    await a.check();
    expect(held(a)).toBe(false);
  });

  it("still holds while the dialog may not be drawn yet", async () => {
    const a = await marked({ empty: true });
    clock += SETTLE_MS - 1;
    await a.check();
    expect(held(a)).toBe(true);
  });
});
