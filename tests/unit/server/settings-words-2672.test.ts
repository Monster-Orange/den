import { beforeAll, describe, expect, it } from "@jest/globals";
import { DEN_SETTINGS } from "../../../src/settings/ui/settings-registry.js";

const rows = DEN_SETTINGS as { id: string; description?: string }[];
let plainDesc: (d: string) => string;

beforeAll(async () => {
  Object.assign(globalThis, { document: { addEventListener: () => {} } });
  ({ plainDesc } = await import("../../../src/settings/ui/settings-popup.js"));
});

const drawn = (r: { id: string; description?: string }) => {
  const text = (plainDesc(r.description ?? "") as string)
    .replace(/__DEN_TITLE__/g, "")
    .replace(/:\/\/__DEN_CLI__\./g, "://");
  if (r.id === "server.gate_route_commands")
    return text.replace("node --test", "");
  return r.id.endsWith(".approvals_critical")
    ? text.replace("repo_clone, service_try", "")
    : text;
};
const INTERNAL =
  /__DEN_CLI__|`|\.(?:md|log|yml|yaml|json|toml)\b|\b[a-z]+_[a-z_]+\b|\bDEN_[A-Z_]+|(?:^|[\s(])--[a-z]|\bPATH\b|\bgh and\b|\bdoctor\b|\bweb (?:up|login)\b/;

describe("settings row help is in plain words (issue 2672)", () => {
  it("lets one row name node --test, a value a person types into its box, and nothing else", () => {
    const hit = (id: string, description: string) =>
      INTERNAL.test(drawn({ id, description }));
    expect(hit("server.gate_route_commands", "Empty: node --test.")).toBe(
      false,
    );
    expect(hit("server.gate_route_commands", "Empty: node --test --x.")).toBe(
      true,
    );
    expect(hit("server.gate_route_commands", "Run with --force.")).toBe(true);
    expect(hit("server.gate_slots", "Empty: node --test.")).toBe(true);
  });

  it("shows no command, file name or internal name in any row's help", () => {
    const off = rows
      .filter((r) => INTERNAL.test(drawn(r)))
      .map((r) => `${r.id}: ${INTERNAL.exec(drawn(r))![0]}`);
    expect(off).toEqual([]);
  });
});
