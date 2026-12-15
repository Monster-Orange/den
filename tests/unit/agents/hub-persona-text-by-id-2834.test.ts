import { afterEach, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { personaFor } from "../../../src/agents/persona-pin.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";
import {
  hasHubText,
  hubKey,
  keepHubText,
  loadHubPersonas,
  offeredHubPersonas,
  pinnedHubPersona,
  writeHubOffers,
  type HubPersonaText,
} from "../../../src/shared/agents/hub-personas.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2834-"));
  dirs.push(d);
  return d;
};
const MARK_A = "mark-a-2834";
const MARK_B = "mark-b-2834";
const MARK_OLD = "mark-old-2834";
const KEY = hubKey("https://hub.example.test");

const persona = (id: string, said: string): HubPersonaText => ({
  id,
  slug: "release",
  version: 1,
  name: "Release",
  summary: "About release",
  instructions: said,
});
const serve = (d: string, p: HubPersonaText) => {
  if (!hasHubText(d, KEY, p)) keepHubText(d, KEY, p);
  writeHubOffers(d, KEY, [p]);
};
const said = (d: string) => offeredHubPersonas(d)[0]?.persona.prompt ?? "";

describe("2834: Hub persona text is kept per Hub persona id", () => {
  it("a second persona with the same short name and version gets its own text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    expect(said(d).includes(MARK_A)).toBe(true);
    expect(hasHubText(d, KEY, persona("hub-id-b", "x"))).toBe(false);
    serve(d, persona("hub-id-b", MARK_B));
    const got = said(d);
    expect(got.includes(MARK_B)).toBe(true);
    expect(got.includes(MARK_A)).toBe(false);
  });

  it("serving the first persona again still gives its own text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    serve(d, persona("hub-id-b", MARK_B));
    serve(d, persona("hub-id-a", MARK_A));
    expect(said(d).includes(MARK_A)).toBe(true);
  });

  it("an old-named file is never used for an offer that has a Hub id", () => {
    const d = state();
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_OLD}\n`,
    );
    const p = persona("hub-id-b", MARK_B);
    expect(hasHubText(d, KEY, p)).toBe(false);
    writeHubOffers(d, KEY, [p]);
    expect(offeredHubPersonas(d)).toEqual([]);
  });

  it("an agent pinned to a version kept under the old name still finds its text", () => {
    const d = state();
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_OLD}\n`,
    );
    const hash = pinnedHashOfLegacy(d);
    expect(
      pinnedHubPersona(d, "hub.release", 1, hash)?.prompt?.includes(MARK_OLD),
    ).toBe(true);
  });

  it("an agent pinned to a version kept under the new name finds its text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    const hash = offeredHubPersonas(d)[0].persona.hash ?? "";
    expect(
      pinnedHubPersona(d, "hub.release", 1, hash)?.prompt?.includes(MARK_A),
    ).toBe(true);
  });
});

describe("2834: upgrade, an agent with no pin and an old-named text, Hub unreachable", () => {
  const legacy = (d: string) => {
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_OLD}\n`,
    );
  };
  const rec = { persona: "hub.release" } as AgentRecord;
  const all = (d: string) => new Map(loadHubPersonas(d).map((p) => [p.id, p]));

  it("finds no persona, so the start is refused and no text is given", () => {
    const d = state();
    legacy(d);
    writeHubOffers(d, KEY, [persona("hub-id-b", MARK_B)]);
    expect(all(d).size).toBe(0);
    expect(personaFor({ stateDir: () => d }, rec, all(d))).toBeUndefined();
  });

  it("once Hub is reachable again the persona has its own text", () => {
    const d = state();
    legacy(d);
    serve(d, persona("hub-id-b", MARK_B));
    const got = personaFor({ stateDir: () => d }, rec, all(d));
    expect(got?.prompt?.includes(MARK_B)).toBe(true);
    expect(got?.prompt?.includes(MARK_OLD)).toBe(false);
  });
});

function pinnedHashOfLegacy(d: string): string {
  const file = path.join(d, "hub-personas", KEY, "release@1.md");
  return createHash("sha256")
    .update(fs.readFileSync(file, "utf-8"))
    .digest("hex");
}
