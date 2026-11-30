import { describe, expect, it } from "@jest/globals";
import { loggedPath } from "../../../src/logs-audit/logged-path.js";

describe("hardening: the id routes the log masks", () => {
  it.each([
    ["/api/signin/code/abc123", "/api/signin/code/:id"],
    ["/api/signin/code/abc123/withdraw", "/api/signin/code/:id/withdraw"],
    ["/api/github/signin/abc123", "/api/github/signin/:id"],
    ["/api/web/owner/link/abc123", "/api/web/owner/link/:id"],
    ["/api/web/logins/abc123", "/api/web/logins/:id"],
  ])("%s is written as %s", (p, want) => {
    expect(loggedPath(p)).toBe(want);
  });

  it("other routes are written as they came", () => {
    expect(loggedPath("/api/approvals/a1")).toBe("/api/approvals/a1");
    expect(loggedPath("/api/web/logins")).toBe("/api/web/logins");
    expect(loggedPath("/agents")).toBe("/agents");
  });
});
