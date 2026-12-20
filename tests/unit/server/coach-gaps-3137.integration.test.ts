import * as fs from "fs";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { denAuth } from "./helpers/den-auth.js";
import { asPersonIf } from "./helpers/as-person.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { markSeen, readSeen } from "../../../src/coach/seen.js";
import {
  COACH_NOTE_SUBJECT,
  NotificationStore,
} from "../../../src/notifications/notifications.js";

let s: AgentsPageServer;

beforeAll(async () => {
  s = await startAgentsPageServer();
}, 60_000);
afterAll(async () => {
  await s?.stop();
});

const call = async (p: string, body: unknown) => {
  const r = await asPersonIf(true, s.stateDir, () =>
    fetch(`${s.base}${p}`, {
      method: "POST",
      headers: {
        ...denAuth(s.stateDir),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );
  return r.status;
};

const until = async (f: () => boolean): Promise<void> => {
  const end = Date.now() + 15_000;
  while (!f()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 50));
  }
};

describe("issue 3137: what the real server does with the Coach", () => {
  it("a run forgets a seen finding that has gone away", async () => {
    fs.mkdirSync(path.join(s.stateDir, "coach"), { recursive: true });
    markSeen(s.stateDir, ["polling:gone-agent"]);
    expect(readSeen(s.stateDir)).toEqual(["polling:gone-agent"]);
    expect(await call("/api/coach/run", {})).toBeLessThan(300);
    await until(() => readSeen(s.stateDir).length === 0);
  }, 30_000);

  it('"Mark all read" marks the Coach\'s note', async () => {
    const store = new NotificationStore(s.stateDir);
    store.add({
      kind: "finished",
      subject: COACH_NOTE_SUBJECT,
      scope: "all",
      text: "coach",
    });
    const note = () =>
      new NotificationStore(s.stateDir)
        .list()
        .find((n) => n.subject === COACH_NOTE_SUBJECT)!;
    expect(note().read).toBe(false);
    expect(await call("/api/notifications/read", { all: true })).toBe(200);
    expect(note().read).toBe(true);
  });
});
