import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { noteUnapproved } from "../../../src/hub-link/hub-persona-notes.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const KEY = "bell.m.personaUnapproved";
const ROW = {
  slug: "scribe",
  id: "id-scribe",
  version: 1,
  name: "Scribe",
  summary: "About scribe",
};
const GONE = { id: "id-scribe", slug: "scribe", retired_on: "2026-12-23" };
const OFFERED = { personas: [ROW], retired: [] };
const WITHDRAWN = { personas: [], retired: [] };

const hub = (answer: Record<string, unknown>) =>
  (async (input: string | URL) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/personas") return Response.json(answer);
    return Response.json({ ...ROW, body: "SCRIBE-ONE" });
  }) as unknown as typeof fetch;

async function sync(r: Rig, answer: Record<string, unknown>) {
  const got = await syncHubPersonas(r.stateDir, HUB, { fetch: hub(answer) });
  noteUnapproved(r.stateDir, got);
}
const notes = (r: Rig) =>
  new NotificationStore(r.stateDir).list().filter((n) => n.msg?.key === KEY);

async function used(agents: number): Promise<Rig> {
  const r = await rig();
  await sync(r, OFFERED);
  for (let i = 0; i < agents; i++)
    expect(
      await cmdAgents(
        ["start", "-w", "north", "--persona", "hub.scribe", "--id", `s${i}`],
        r.deps,
      ),
    ).toBe(0);
  return r;
}

describe("2764: the bell says once that a persona has no approved version", () => {
  it("posts one note however many agents use it and however often Den reads", async () => {
    const r = await used(2);
    await sync(r, WITHDRAWN);
    await sync(r, WITHDRAWN);
    expect(notes(r)).toHaveLength(1);
    expect(notes(r)[0]).toMatchObject({
      msg: { key: KEY, vars: { name: "Scribe" } },
    });
    expect(notes(r)[0].link).toBeUndefined();
  });

  it("posts again when it is approved and then loses that again", async () => {
    const r = await used(1);
    await sync(r, WITHDRAWN);
    await sync(r, OFFERED);
    await sync(r, WITHDRAWN);
    expect(notes(r)).toHaveLength(2);
  });

  it("posts nothing when Hub cannot be reached", async () => {
    const r = await used(1);
    for (const answer of [
      () => Promise.reject(new Error("offline")),
      async () => new Response("{}", { status: 500 }),
      async () => Response.json({ retired: [] }),
    ]) {
      const got = await syncHubPersonas(r.stateDir, HUB, {
        fetch: answer as unknown as typeof fetch,
      });
      expect(got.state).toBe("unreachable");
      noteUnapproved(r.stateDir, got);
    }
    expect(notes(r)).toHaveLength(0);
  });

  it("posts nothing for a list with a row Den cannot read", async () => {
    const r = await used(1);
    await sync(r, { personas: [{ name: "Scribe" }], retired: [] });
    expect(notes(r)).toHaveLength(0);
  });

  it("posts nothing for a retired persona", async () => {
    const r = await used(1);
    await sync(r, { personas: [], retired: [GONE] });
    expect(notes(r)).toHaveLength(0);
  });

  it("posts nothing when Hub sends no retired list", async () => {
    const r = await used(1);
    await sync(r, { personas: [] });
    expect(notes(r)).toHaveLength(0);
  });

  it("posts nothing for a persona no agent uses", async () => {
    const r = await used(0);
    await sync(r, WITHDRAWN);
    expect(notes(r)).toHaveLength(0);
  });
});
