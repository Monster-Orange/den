import { describe, expect, it } from "@jest/globals";
import { DEN_SETTINGS } from "../../../src/settings/ui/settings-registry.js";

type Row = {
  id: string;
  shell?: (ctx: unknown, row: Row) => { kind: string; status?: string };
};

describe("Updates › Update checks on a phone (issue 2672)", () => {
  it.each(["user", "org", "default"])(
    "draws its value as text that wraps, naming no file (%s)",
    (from) => {
      const row = (DEN_SETTINGS as Row[]).find(
        (r) => r.id === "server.update_check",
      )!;
      const drawn = row.shell!(
        { data: { server_agent_self_update_from: from } },
        row,
      );
      expect(drawn.kind).toBe("action");
      expect(drawn.status).toBeTruthy();
      expect(drawn.status).not.toMatch(/\.yml|config\//);
    },
  );
});
