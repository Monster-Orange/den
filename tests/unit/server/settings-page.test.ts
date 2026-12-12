import { describe, expect, it } from "@jest/globals";
import {
  countText,
  readLocation,
  rowMatches,
  scopeText,
  sections,
  settingsUrl,
} from "../../../src/ui/server/public/settings-page.js";
import { enText } from "./helpers/en-catalog.js";
import {
  DEN_SETTINGS,
  DEN_SETTING_CATEGORIES,
} from "../../../src/settings/ui/settings-registry.js";

describe("issue 158: the loop's addition", () => {
  it("its field stops at the server's limit, so a long paste isn't a bare 400", () => {
    const row = DEN_SETTINGS.find(
      (r) => r.id === "workspace.hub_delivery_loop_extra",
    ) as { control: { type: string; maxLength?: number } } | undefined;
    expect(row?.control).toEqual({ type: "text", maxLength: 2000 });
  });
});

const cats = DEN_SETTING_CATEGORIES.slice().sort((a, b) => a.order - b.order);
const ids = (q: string) =>
  sections(cats, DEN_SETTINGS, q).map((s) => [
    s.category.id,
    s.rows.map((r) => r.id),
  ]);

describe("search", () => {
  it("no query: every category, in order, with all its rows", () => {
    const all = sections(cats, DEN_SETTINGS, "");
    expect(all.map((s) => s.category.id)).toEqual([
      "appearance",
      "editor",
      "navigation",
      "graph",
      "access",
      "server",
      "hub",
      "agents",
      "notifications",
      "alerts-server",
      "secrets",
      "embed",
      "cli",
      "projects",
      "defaults",
      "workspace",
      "project-agents",
      "distribution",
    ]);
    expect(all.reduce((n, s) => n + s.rows.length, 0)).toBe(
      DEN_SETTINGS.length,
    );
  });

  it("matches the label, the description and the keywords; matches stay under their heading", () => {
    expect(ids("terminal")).toEqual([
      ["editor", ["terminal"]],
      [
        "server",
        [
          "server.login_env",
          "server.sessions_max",
          "server.sessions_close_grace",
          "server.sessions_size_claim_grace",
          "server.sessions_size_leave_grace",
          "server.sessions_io_ping",
          "server.sessions_pty_close",
          "server.sessions_pty_warn",
          "server.sessions_pty_machine",
        ],
      ],
      [
        "agents",
        [
          "agents.settings_integrations",
          "agents.pane_reconnect",
          "agents.pane_reconnect_window",
          "agents.pane_reconnect_wait",
          "agents.max_concurrent",
          "agents.list_host_wait",
          "agents.draft_hold_max",
        ],
      ],
      ["cli", ["cli.cli_tabs"]],
    ]);
    expect(ids("stack.yml")).toEqual([["editor", ["editor_overrides"]]]);
    expect(ids("dark")).toEqual([["appearance", ["appearance.mode"]]]);
    expect(ids("RAIL hide")).toEqual([["navigation", ["shell.pages"]]]);
  });

  it("nothing matches: no sections, and the count says so", () => {
    expect(sections(cats, DEN_SETTINGS, "zzzz-nothing")).toEqual([]);
    expect(countText(0)).toBe(enText("set.ui.countNone"));
    expect(countText(1)).toBe("1 setting matches");
    expect(countText(3)).toBe("3 settings match");
  });

  it("a row whose category isn't registered waits for it", () => {
    const rows = [
      {
        id: "x.one",
        category: "later",
        label: "One",
        description: "",
        keywords: [],
      },
    ];
    expect(sections(cats, rows, "")).toEqual([]);
    expect(
      sections([...cats, { id: "later", label: "Later", order: 99 }], rows, "")
        .length,
    ).toBe(1);
    expect(rowMatches(rows[0], "one")).toBe(true);
  });
});

describe("the URL keeps #category and ?q=", () => {
  it("reads them", () => {
    expect(
      readLocation({ search: "?q=dark%20mode&ws=b", hash: "#appearance" }),
    ).toEqual({ category: "appearance", q: "dark mode" });
    expect(readLocation({ search: "", hash: "" })).toEqual({
      category: null,
      q: "",
    });
  });
  it("writes them, keeping other params", () => {
    const loc = { pathname: "/settings", search: "?ws=b", hash: "" };
    expect(settingsUrl(loc, { category: "graph", q: "dir" })).toBe(
      "/settings?ws=b&q=dir#graph",
    );
    expect(
      settingsUrl({ ...loc, search: "?q=x" }, { category: "editor", q: "" }),
    ).toBe("/settings#editor");
  });
});

describe("scope tags", () => {
  it("User, Workspace · <ws>, Distribution · read-only", () => {
    expect(scopeText({ scope: "user" }, "a")).toBe("User");
    expect(scopeText({ scope: "workspace" }, "ws-b")).toBe(
      "Project setup · ws-b",
    );
    expect(scopeText({ scope: "distribution" }, "a")).toBe(
      "Distribution · read-only",
    );
  });
});
