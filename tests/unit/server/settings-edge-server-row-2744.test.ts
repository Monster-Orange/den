import { describe, expect, it, jest } from "@jest/globals";
import { SERVER_ROWS } from "../../../src/settings/ui/settings-rows-server.js";
import { sectionOf } from "../../../src/settings/ui/settings-layout.js";
import { netData, netPatch } from "../../../src/ui/server/net-settings.js";
import { personOnlyFields } from "../../../src/shared/settings-who.js";

type Row = {
  id: string;
  category: string;
  keys?: string[];
  control: { type: string; options?: { value: string }[] };
  read: (ctx: unknown) => unknown;
  write?: (v: unknown, ctx: unknown) => unknown;
};
const rows = SERVER_ROWS as unknown as Row[];
const at = rows.findIndex((r) => r.id === "server.edge_server");
const row = () => rows[at]!;

describe("issue 2744: Settings has a row for the shared edge server", () => {
  it("sits just above Proxy addresses, in the same section", () => {
    expect(rows[at + 1]?.id).toBe("server.edge_publish_addresses");
    expect(sectionOf(row())).toBe(sectionOf(rows[at + 1]!));
  });

  it("offers auto and off, auto by default", () => {
    expect(row().control.type).toBe("seg");
    expect(row().control.options?.map((o) => o.value)).toEqual(["auto", "off"]);
    expect(row().read({ data: {} })).toBe("auto");
    expect(row().read({ data: { edge_server: "off" } })).toBe("off");
  });

  it("saves with the pane's Save", () => {
    const post = jest.fn();
    row().write!("off", { post });
    expect(post).toHaveBeenCalledWith({ edge_server: "off" });
  });

  it("only a person saves it", () => {
    expect(personOnlyFields({ edge_server: "off" }, false)).toEqual([
      "edge_server",
    ]);
  });

  it("the server writes it, keeps the rest of edge, and refuses another value", () => {
    const user: Record<string, unknown> = {
      edge: { aliases: ["a.localhost"] },
    };
    expect(netPatch(user, undefined, undefined, "off")).toEqual({ ok: true });
    expect(user.edge).toEqual({ aliases: ["a.localhost"], server: "off" });
    expect(netPatch(user, undefined, undefined, "on").ok).toBe(false);
    expect(netPatch(user, undefined, undefined, undefined)).toEqual({
      ok: true,
    });
    expect(user.edge).toEqual({ aliases: ["a.localhost"], server: "off" });
  });

  it("the page is told what is in force", () => {
    expect(["auto", "off"]).toContain(netData({}).edge_server);
  });
});
