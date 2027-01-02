import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  sectionOf,
  layoutRows,
} from "../../../src/settings/ui/settings-layout.js";

const order = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "../../fixtures/settings-registry-order.json"),
    "utf-8",
  ),
) as { rows: [string, string][] };
const rows = (ids: string) => ids.split(" ").map((id) => ({ id }));
const placed = (section: string, ids: string) =>
  layoutRows(section, rows(ids), (k: string) => k).map(
    (r: { id: string; more?: boolean; heading?: string }) => [
      r.id,
      r.more === true,
      r.heading ?? "",
    ],
  );

describe("settings layout: which section a row is in (issue 2672)", () => {
  it.each([
    ["server.self_update", "server", "updates"],
    ["server.team_version", "server", "updates"],
    ["server.maintainer", "server", "updates"],
    ["server.gate_cpu", "server", "tests"],
    ["server.gate_claim", "server", "tests"],
    ["server.github_watch_interval", "server", "github"],
    ["server.owner_name_timeout", "server", "github"],
    ["server.address", "server", "access"],
    ["server.address_check_timeout", "server", "access"],
    ["server.bridge_listen", "server", "access"],
    ["server.edge_publish_addresses", "server", "access"],
    ["server.restart", "server", "server"],
    ["cli.signin", "cli", "access"],
    ["cli.sudo", "cli", "access"],
    ["cli.local_dev", "cli", "server"],
    ["cli.cli_tabs", "cli", "server"],
    ["cli.log_window_lines", "cli", "server"],
    ["cli.op_token", "secrets", "secrets"],
    ["agents.max_concurrent", "agents", "agents"],
  ])("%s goes from %s to %s", (id, category, section) => {
    expect(sectionOf({ id, category })).toBe(section);
  });

  it.each([
    ["appearance.org-theme", "appearance"],
    ["cli.web_port", "cli"],
    ["distribution.brand", "distribution"],
    ["distribution.domain", "distribution"],
    ["distribution.environments", "distribution"],
    ["distribution.github_org", "distribution"],
    ["distribution.orgs", "distribution"],
    ["distribution.web_port", "distribution"],
  ])("drops the read-only row %s", (id, category) => {
    expect(sectionOf({ id, category })).toBeNull();
  });

  it("leaves no Command line or Distribution section", () => {
    const sections = new Set(
      order.rows.map(([id, category]) => sectionOf({ id, category })),
    );
    expect(sections.has("cli")).toBe(false);
    expect(sections.has("distribution")).toBe(false);
  });
});

describe("settings layout: what shows and what is under More (issue 2672)", () => {
  it("orders the everyday Server rows first and heads the rest", () => {
    expect(
      placed(
        "server",
        "server.crash_loop server.sessions_max cli.log_window_lines server.restart server.sessions_io_ping server.login_env",
      ),
    ).toEqual([
      ["server.restart", false, ""],
      ["server.sessions_max", false, ""],
      ["cli.log_window_lines", true, "set.layout.terminals"],
      ["server.sessions_io_ping", true, "set.layout.terminals"],
      ["server.crash_loop", true, "set.layout.crash"],
      ["server.login_env", true, "set.layout.other"],
    ]);
  });

  it("shows the everyday Tests rows under their headings", () => {
    expect(
      placed(
        "tests",
        "server.gate_claim server.gate_boxes server.gate_cpu server.gate_load_hold_per_core server.gate_boxes.add server.gate_brand_new",
      ),
    ).toEqual([
      ["server.gate_cpu", false, "set.layout.atOnce"],
      ["server.gate_boxes", false, "set.layout.machines"],
      ["server.gate_boxes.add", false, "set.layout.machines"],
      ["server.gate_load_hold_per_core", true, "set.layout.holdBack"],
      ["server.gate_claim", true, "set.layout.timeLimits"],
      ["server.gate_brand_new", true, "set.layout.other"],
    ]);
  });

  it("keeps a runtime's everyday rows and hides its sign-in rows", () => {
    expect(
      placed(
        "agents",
        "agents.runtimes|claude|token agents.runtimes agents.runtimes|claude agents.max_concurrent agents.hook_wait",
      ),
    ).toEqual([
      ["agents.runtimes", false, "set.layout.runtimes"],
      ["agents.runtimes|claude", false, "set.layout.runtimes"],
      ["agents.max_concurrent", false, "set.layout.howMany"],
      ["agents.runtimes|claude|token", true, "set.layout.signIn"],
      ["agents.hook_wait", true, "set.layout.timing"],
    ]);
  });

  it("lists each runtime's other copies right under that runtime (issue 3650)", () => {
    expect(
      placed(
        "agents",
        "agents.runtimes agents.runtimes|claude agents.runtimes|claude|others agents.runtimes|codex agents.runtimes|codex|path agents.runtimes|codex|others agents.runtimes|claude|token",
      ),
    ).toEqual([
      ["agents.runtimes", false, "set.layout.runtimes"],
      ["agents.runtimes|claude", false, "set.layout.runtimes"],
      ["agents.runtimes|claude|others", false, "set.layout.runtimes"],
      ["agents.runtimes|codex", false, "set.layout.runtimes"],
      ["agents.runtimes|codex|path", false, "set.layout.runtimes"],
      ["agents.runtimes|codex|others", false, "set.layout.runtimes"],
      ["agents.runtimes|claude|token", true, "set.layout.signIn"],
    ]);
  });

  it.each([
    ["access", "access.waiting|approve|0"],
    ["access", "access.waiting|code|0"],
    ["access", "access.pair|link"],
    ["embed", "embed.origins.add"],
    ["embed", "embed.origins.add.agent"],
    ["agents", "agents.runtimes|codex|path"],
    ["tests", "server.gate_runners.add"],
  ])("shows %s's %s beside its row, not under More", (section, id) => {
    const out = layoutRows(section, [{ id }], (k: string) => k) as {
      more?: boolean;
    }[];
    expect(out[0].more).toBeUndefined();
  });

  it("puts a skill pack's skills behind one Choose skills fold that counts them", () => {
    const out = layoutRows(
      "agents",
      rows(
        "agents.skill_packs.pstack|on agents.skill_packs.pstack.about agents.skill_packs.pstack.skills agents.skill_packs.pstack|skill|how agents.skill_packs.pstack|skill|why agents.coach",
      ),
      (k: string) => (k === "set.layout.chooseSkills" ? "skills:{n}" : k),
    ) as { id: string; more?: boolean; fold?: string }[];
    expect(out.map((r) => [r.id, r.fold ?? "", r.more === true])).toEqual([
      ["agents.skill_packs.pstack|on", "", false],
      ["agents.skill_packs.pstack.about", "skills:2", false],
      ["agents.skill_packs.pstack.skills", "skills:2", false],
      ["agents.skill_packs.pstack|skill|how", "skills:2", false],
      ["agents.skill_packs.pstack|skill|why", "skills:2", false],
      ["agents.coach", "", false],
    ]);
  });

  it("leaves a section it has no plan for as it is", () => {
    expect(placed("appearance", "a b")).toEqual([
      ["a", false, ""],
      ["b", false, ""],
    ]);
  });
});
