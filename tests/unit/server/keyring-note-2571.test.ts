import { describe, expect, it } from "@jest/globals";
import { keyringNote } from "../../../src/settings/ui/keyring-note.js";

const t = (k: string, v?: Record<string, string>) => `${k}|${v?.store ?? ""}`;

describe("the Settings note for a keychain-locked secrets store (issue 2571)", () => {
  it("names the store by the code the API sent, from the thrown error or the answer", () => {
    const body = { code: "keyring_unavailable", provider: "doppler" };
    expect(keyringNote({ code: body.code, data: body }, t)).toBe(
      "keep.keyring|Doppler",
    );
    expect(keyringNote(body, t)).toBe("keep.keyring|Doppler");
  });

  it("an unknown store gets the generic name; any other failure gets nothing", () => {
    expect(keyringNote({ code: "keyring_unavailable" }, t)).toBe(
      "keep.keyring|keep.keyring.store|",
    );
    expect(
      keyringNote({ code: "internal", data: { provider: "doppler" } }, t),
    ).toBe("");
    expect(keyringNote(undefined, t)).toBe("");
  });
});
