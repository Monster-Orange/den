import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { failureNotice } from "../../../src/outbox/notice.js";
import { sharedOutbox } from "../../../src/outbox/shared.js";

const dirs: string[] = [];
afterAll(() =>
  dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })),
);

describe("the shared outbox sends a failed message's notice back through itself (issue 3111)", () => {
  it("a message from an agent that cannot be delivered leaves a notice waiting in the outbox for that agent", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "n3111-"));
    dirs.push(dir);
    const d = {
      stateDir: () => dir,
      connectExisting: async () => null,
    } as unknown as AgentsResolved;
    const outbox = sharedOutbox(d, dir);
    const id = outbox.send("ghost-agent", "hello", {
      kind: "agent",
      name: "den-worker-9",
    });
    await outbox.tick("ghost-agent");
    const failed = outbox.status("ghost-agent").find((m) => m.id === id)!;
    expect(failed.state).toBe("failed");
    await new Promise((r) => setImmediate(r));
    const notices = outbox.status("den-worker-9");
    expect(notices.map((m) => m.text)).toContain(
      failureNotice("ghost-agent", failed),
    );
  });
});
