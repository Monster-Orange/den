import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const PIN = "41e400932eca0000000000000000000000000000";

function row(folded: boolean, licencePath = "LICENSE") {
  const js = `
    const { settingsRow } = await import("./gate/1631.mjs");
    let open = ${!folded};
    const link = (text, href) => ({
      waitFor: async () => { if (!open) throw new Error("hidden"); },
      count: async () => (open ? 1 : 0),
      getAttribute: async () => href,
      textContent: async () => text,
    });
    const found = (name) => name === "Licence"
      ? link("Licence", "https://x/blob/${PIN}/pstack/${licencePath}")
      : link("41e4009", "https://x/tree/${PIN}/pstack");
    const fold = { first() { return this; }, click: async () => { open = true; }, count: async () => 1 };
    const page = {
      evaluate: async (_f, key) => key === "set.layout.chooseSkills" ? "Choose skills ({n})" : "Licence",
      getByRole: (_r, o) => found(o.name),
      getByText: (re) => re.test("Choose skills (54)") ? fold : { first() { return this; }, count: async () => 0 },
      locator: (sel) => sel === "dialog[open]" ? { getByText: page.getByText } : { count: async () => 1 },
    };
    const out = await settingsRow({
      page, browser: "chromium", width: 1280,
      api: async () => ({ skill_packs: { packs: [{ name: "pstack", commit: "${PIN}", path: "pstack", license: "MIT", skills: ["a"] }] } }),
      goto: async () => {}, shot: async () => {},
    });
    console.log(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: path.resolve(__dirname, "../../.."),
    encoding: "utf8",
  });
  if (!r.stdout) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as { treeText: string | null; licence: number };
}

describe("gate 1631 Settings row", () => {
  it("opens the pack's closed skills fold, then finds the pin and licence", () => {
    expect(row(true)).toMatchObject({ treeText: "41e4009", licence: 1 });
  });

  it("an open row is read as it is", () => {
    expect(row(false)).toMatchObject({ treeText: "41e4009", licence: 1 });
  });

  it("a licence link to the wrong address still fails", () => {
    expect(row(true, "README")).toMatchObject({ licence: 0 });
  });
});
