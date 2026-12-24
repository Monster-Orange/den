import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  approvalView,
  createApprovalQueue,
  type HeldAction,
} from "../../../src/approvals/approval-routes.js";
import { tellingQueue } from "../../../src/approvals/decision-notice.js";
import { resultOf } from "../../../src/approvals/held-shape.js";
import { startedRun } from "../../../src/approvals/held-later.js";
import { lostNotice } from "../../../src/notifications/held-bell.js";
import type { Approval } from "../../../src/approvals/approvals.js";

let tmp: string;
let finish: (r: unknown) => void;
let told: Approval[];

const action: HeldAction = {
  check: (args) => ({
    ok: true,
    args,
    summary: "run it",
    params: {},
    details: [],
  }),
  run: async () =>
    startedRun(
      new Promise((resolve) => {
        finish = resolve;
      }),
    ),
};

function queue(now?: () => number) {
  return tellingQueue(
    createApprovalQueue({ service_exec: action }, () => tmp, {
      file: path.join(tmp, "held.json"),
      ...(now ? { now } : {}),
    }),
    {
      decided: async (a) => {
        told.push(a);
        return "queued";
      },
    },
  );
}

const ask = (q: ReturnType<typeof queue>): string =>
  q.request({
    actor: "person:someone",
    action: "service_exec",
    args: {},
    summary: "run it",
  }).id;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-held-later-"));
  told = [];
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const settle = () => new Promise((r) => setImmediate(r));

describe("an Allow answers once the command has started (issue 2178)", () => {
  it("answers running, with no result, and tells the asker when it ends", async () => {
    const q = queue();
    const id = ask(q);
    const r = await q.decide(id, "allow", "person:p");
    if (!r.ok) throw new Error(r.error);
    expect(r.approval.state).toBe("running");
    const running = approvalView(q.get(id)!);
    expect(running.state).toBe("running");
    expect(running.result).toBeUndefined();
    expect(told).toEqual([]);

    finish({ ok: true, exitCode: 0 });
    await settle();
    expect(q.get(id)!.state).toBe("done");
    expect(q.get(id)!.result).toEqual({ ok: true, exitCode: 0 });
    expect(told.map((a) => a.state)).toEqual(["done"]);
  });

  it("a run longer than an hour keeps its output for an hour after it ends", async () => {
    let t = Date.now();
    const q = queue(() => t);
    const id = ask(q);
    await q.decide(id, "allow", "person:p");
    t += 90 * 60_000;
    finish({ ok: true, stdout: "done" });
    await settle();
    t += 30 * 60_000;
    q.pending();
    expect(q.get(id)!.result).toEqual({ ok: true, stdout: "done" });
    t += 31 * 60_000;
    q.pending();
    expect(q.get(id)!.ended).toBe(true);
  });

  it("a second Allow while it runs runs nothing and tells nobody", async () => {
    const q = queue();
    const id = ask(q);
    await q.decide(id, "allow", "person:p");
    const again = await q.decide(id, "allow", "person:p");
    expect(again.ok && again.repeat).toBe(true);
    expect(told).toEqual([]);
  });

  it("a restart while it runs: the result is unknown and it may still be running, never that nothing ran", async () => {
    const q = queue();
    const id = ask(q);
    await q.decide(id, "allow", "person:p");
    const after = createApprovalQueue({ service_exec: action }, () => tmp, {
      file: path.join(tmp, "held.json"),
    });
    const a = after.get(id)!;
    expect(a.state).toBe("lost");
    expect(a.interrupted).toBe(true);
    expect(approvalView(a).interrupted).toBe(true);
    const ordinary = { ...a, interrupted: undefined };
    const why = a.lostBecause!;
    expect(lostNotice(a, why).length).toBeLessThan(
      lostNotice(ordinary, why).length,
    );
    expect(a.result).toBeUndefined();
  });
});

describe("the decision notice never cuts output in silence (issue 2178)", () => {
  it("leaves long output out and says where to read it", () => {
    const n = resultOf({
      ok: true,
      stdout: "x".repeat(2000),
      stderr: "short",
      truncated: { stdout: false, stderr: false },
    });
    expect(n.stdout).toBeUndefined();
    expect(n.stderr).toBe("short");
    expect(n.read_with).toBe("approval_check");
  });
});
