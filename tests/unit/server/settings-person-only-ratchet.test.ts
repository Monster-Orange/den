import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { PERSON_ONLY_SETTINGS } from "../../../src/shared/settings-cli-rows.js";
import { SETTINGS_ANYONE } from "../../../src/shared/settings-who.js";

const SRC = fs.readFileSync(
  path.join(__dirname, "../../../src/ui/server/index.ts"),
  "utf-8",
);

function acceptedFields(): string[] {
  const at = SRC.indexOf(
    'if (req.method === "POST") {',
    SRC.indexOf('pathname === "/api/settings"'),
  );
  const open = SRC.indexOf("as {", at);
  const close = SRC.indexOf("};", open);
  return [...SRC.slice(open, close).matchAll(/^\s+(\w+)\?:/gm)].map(
    (m) => m[1],
  );
}

const MUST_BE_PERSON = [
  "hub_allow_tools",
  "hub_delivery_loop",
  "hub_skills",
  "hub_new_text_versions",
  "agents_default_mode",
  "editor",
  "terminal",
  "editor_overrides",
  "shell",
  "editor_open",
  "local_dev",
  "server_agent_self_update",
  "server_agent_pin_commit",
  "server_agent_team_version",
  "approvals_policy",
  "approvals_watch",
  "approvals_critical",
];

describe("every settings field says who may change it", () => {
  it("finds the handler's fields", () => {
    expect(acceptedFields()).toEqual(
      expect.arrayContaining(["hub_allow_tools", "language"]),
    );
  });

  it("each is a person's or anyone's, never both, never neither", () => {
    const person = new Set<string>(PERSON_ONLY_SETTINGS);
    const anyone = new Set(Object.keys(SETTINGS_ANYONE));
    for (const f of acceptedFields())
      expect([f, person.has(f) !== anyone.has(f)]).toEqual([f, true]);
  });

  it("everything that widens agents or names a program is a person's", () => {
    for (const f of MUST_BE_PERSON)
      expect([
        f,
        (PERSON_ONLY_SETTINGS as readonly string[]).includes(f),
      ]).toEqual([f, true]);
  });

  it("anyone's fields each say why", () => {
    for (const [f, why] of Object.entries(SETTINGS_ANYONE))
      expect([f, why.length > 10]).toEqual([f, true]);
  });
});
