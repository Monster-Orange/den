import { describe, expect, it } from "@jest/globals";
import { shellRowOf } from "../../../src/settings/ui/shell-rows.js";

const rowOf = shellRowOf as unknown as (r: unknown, ctx: unknown) => unknown;

describe("issue 2140: a read-only Settings row is the kit's read-only text row", () => {
  it("a readonly control draws a text row with readOnly, not a hand-made note", () => {
    const r = {
      id: "server.version",
      label: "Version",
      description: "The Den you run.",
      control: { type: "readonly" },
      read: () => "0.4.84",
    };
    expect(rowOf(r, {})).toEqual({
      kind: "text",
      id: "server.version",
      label: "Version",
      help: "The Den you run.",
      value: "0.4.84",
      readOnly: true,
    });
  });

  it("a row with no write is read-only too, and an object value shows as empty", () => {
    const r = {
      id: "server.paths",
      label: "Paths",
      control: { type: "text" },
      read: () => ({ a: 1 }),
    };
    expect(rowOf(r, {})).toMatchObject({
      kind: "text",
      id: "server.paths",
      value: "",
      readOnly: true,
    });
  });
});
