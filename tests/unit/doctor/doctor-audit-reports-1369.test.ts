import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { auditReportLines } from "../../../src/doctor/doctor-command.js";
import {
  setAuditSender,
  auditConfig,
} from "../../../src/logs-audit/config-audit.js";

let state = "";
beforeEach(() => {
  state = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-dar-")));
  setAuditSender(null);
});
afterEach(() => fs.rmSync(state, { recursive: true, force: true }));

const now = new Date("2026-11-23T12:00:00.000Z");
const line = (e: Record<string, unknown>) =>
  fs.appendFileSync(path.join(state, "audit.jsonl"), JSON.stringify(e) + "\n");
const check = () => auditReportLines("Den", { stateDir: state, now }).check;

describe("issue 1369: doctor's audit reports row", () => {
  it("none: ok", () => {
    expect(check()).toMatchObject({ id: "audit_reports", status: "ok" });
  });

  it("reports in the last day, taken in or still queued: counted, ok, never their words", () => {
    const real = Date.now();
    const ago = (h: number) => new Date(real - h * 3_600_000).toISOString();
    line({
      ts: ago(2),
      actor: "user",
      queued: true,
      unverified: true,
      verb: "agents",
      detail: "SECRET_WORDS",
    });
    line({
      ts: ago(72),
      actor: "user",
      queued: true,
      unverified: true,
      verb: "agents",
      detail: "old",
    });
    line({
      ts: ago(2),
      actor: "user",
      principal: "person:p",
      verb: "agents",
      detail: "sent",
    });
    auditConfig({ verb: "agents", detail: "SECRET_WORDS" }, state);
    const r = auditReportLines("Den", { stateDir: state, now: new Date(real) });
    expect(r.check.status).toBe("ok");
    expect(r.check.detail).toMatch(
      /^2 audit entries in the last day came in as reports/,
    );
    expect(r.lines.join("\n")).not.toContain("SECRET_WORDS");
  });

  it("the intake dropped some: a warning", () => {
    line({
      ts: "2026-11-23T11:00:00.000Z",
      actor: "user",
      verb: "audit-queue-dropped",
      detail: "queued audit entries dropped: 5 over the intake's cap",
    });
    const c = check();
    expect(c.status).toBe("warn");
    expect(c.detail).toMatch(/dropped queued entries 1 time/);
  });
});
