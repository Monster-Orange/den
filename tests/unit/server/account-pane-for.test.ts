import { describe, expect, it } from "@jest/globals";
import { accountPaneFor } from "../../../src/settings/ui/account-rows.js";

const rows = [
  { id: "agents.personas", category: "agents" },
  { id: "agents.layout", category: "agents" },
  { id: "appearance.mode", category: "appearance" },
  { id: "appearance.org-theme", category: "appearance" },
];

describe("which Account pane an old /settings link opens", () => {
  it("a Settings category that keeps rows in Settings stays in Settings", () => {
    expect(accountPaneFor("agents", rows)).toBeNull();
  });
  it("a moved row opens its Account pane", () => {
    expect(accountPaneFor("agents.layout", rows)).toBe("agents");
  });
  it("a category that moved opens its Account pane", () => {
    expect(accountPaneFor("appearance", rows)).toBe("appearance");
    expect(accountPaneFor("notifications", rows)).toBe("alerts");
  });
  it("an Account pane id that isn't a Settings category opens that pane", () => {
    expect(accountPaneFor("profile", rows)).toBe("profile");
  });
});
