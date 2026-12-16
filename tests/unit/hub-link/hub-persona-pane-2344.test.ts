import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import {
  copyPersonaToHub,
  hubPane,
} from "../../../src/hub-link/hub-persona-pane.js";

const HUB = { url: "https://hub.example.test", token: "t" };
const LINK = { url: HUB.url, company: "acme" };
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2344-"));
  dirs.push(d);
  return d;
};

const MINE = {
  id: "My_Helper.v2",
  displayName: "My helper",
  description: "does things",
  role: "reviewer",
  category: "engineering",
  prompt: "DO THINGS",
};

function answer(status: number, body: unknown = {}) {
  const sent: { url: string; method: string; body: unknown; auth: string }[] =
    [];
  const f = (async (url: string, init: RequestInit) => {
    sent.push({
      url: String(url),
      method: String(init.method),
      body: init.body ? JSON.parse(String(init.body)) : null,
      auth: (init.headers as Record<string, string>).Authorization,
    });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, sent };
}

describe("2344: Copy to Hub", () => {
  it("posts the agreed fields, and no mode or commands", async () => {
    const h = answer(201, { id: "p1" });
    const wide = {
      ...MINE,
      permissionMode: "all",
      allowedCommands: ["npm test"],
    };
    expect(await copyPersonaToHub(wide, HUB, { fetch: h.f })).toEqual({
      ok: true,
      slug: "my-helper-v2",
    });
    expect(h.sent).toEqual([
      {
        url: "https://hub.example.test/api/personas",
        method: "POST",
        auth: "Bearer t",
        body: {
          slug: "my-helper-v2",
          name: "My helper",
          summary: "does things",
          role: "reviewer",
          category: "engineering",
          body: "DO THINGS",
        },
      },
    ]);
  });

  it.each([
    [409, { code: "persona_exists" }, { code: "persona_exists" }],
    [403, { code: "persona_forbidden" }, { code: "persona_forbidden" }],
    [403, { code: "install_refused" }, { code: "persona_forbidden" }],
    [
      400,
      { code: "persona_invalid", field: "name" },
      { code: "persona_invalid", field: "name" },
    ],
    [401, {}, { code: "hub_rejected" }],
    [404, {}, { code: "hub_no_personas" }],
    [500, {}, { code: "hub_unreachable" }],
  ])("answers %i %j with its code", async (status, body, said) => {
    expect(
      await copyPersonaToHub(MINE, HUB, { fetch: answer(status, body).f }),
    ).toEqual({ ok: false, ...said });
  });

  it("says unlinked with no Hub, and asks nothing", async () => {
    expect(await copyPersonaToHub(MINE, null)).toEqual({
      ok: false,
      code: "hub_unlinked",
    });
  });
});

const ROW = {
  id: "rec_1",
  slug: "scribe",
  version: 4,
  name: "Scribe",
  visibility: "company",
  owner: "maya",
};
const listing = (rows: unknown[]) =>
  (async (url: string) =>
    Response.json(
      new URL(String(url)).pathname === "/api/personas"
        ? { personas: rows }
        : { ...(rows[0] as object), body: "SCRIBE" },
    )) as unknown as typeof fetch;
const down = (async () => {
  throw new Error("offline");
}) as unknown as typeof fetch;

describe("2344: what the pane is told about Hub", () => {
  it("not linked: says so, with no Hub personas", () => {
    expect(hubPane(state(), null)).toEqual({
      state: "unlinked",
      personas: {},
    });
  });

  it("linked and read: version, share, owner and the links", async () => {
    const dir = state();
    await syncHubPersonas(
      dir,
      { ...HUB, company: "acme" },
      { fetch: listing([ROW]) },
    );
    const pane = hubPane(dir, LINK);
    expect(pane).toMatchObject({
      state: "ok",
      company: "acme",
      newUrl: "https://hub.example.test/acme/personas/new",
      personas: {
        "hub.scribe": {
          version: 4,
          visibility: "company",
          owner: "maya",
          url: "https://hub.example.test/acme/personas/rec_1",
        },
      },
    });
    expect(Number.isNaN(Date.parse(pane.readAt!))).toBe(false);
  });

  it("unreachable: keeps the last copy and when it was read", async () => {
    const dir = state();
    const at = { ...HUB, company: "acme" };
    await syncHubPersonas(dir, at, { fetch: listing([ROW]) });
    const read = hubPane(dir, LINK).readAt;
    await syncHubPersonas(dir, at, { fetch: down });
    const pane = hubPane(dir, LINK);
    expect(pane).toMatchObject({ state: "unreachable", readAt: read });
    expect(Object.keys(pane.personas)).toEqual(["hub.scribe"]);
  });

  it("linked, nothing shared", async () => {
    const dir = state();
    await syncHubPersonas(dir, HUB, { fetch: listing([]) });
    expect(hubPane(dir, { url: HUB.url })).toMatchObject({
      state: "ok",
      personas: {},
    });
  });

  it("carries what waits for the Allow", async () => {
    const dir = state();
    await syncHubPersonas(dir, HUB, {
      fetch: listing([{ ...ROW, mode: "auto", allowed_commands: ["git"] }]),
    });
    expect(hubPane(dir, { url: HUB.url }).personas["hub.scribe"].ask).toEqual({
      mode: "auto",
      allowedCommands: ["git"],
      allowed: false,
    });
  });
});
