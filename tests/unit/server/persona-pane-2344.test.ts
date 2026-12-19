import { afterEach, describe, expect, it } from "@jest/globals";
import {
  copyMessageKey,
  personasAct,
  personasShell,
} from "../../../src/ui/server/public/persona-pane.js";

const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => {
  delete g.window;
  delete g.document;
});

interface Row {
  id: string;
  kind: string;
  status?: string;
  help?: string;
  empty?: string;
  failed?: boolean;
  value?: string;
  buttons?: { action: string }[];
  rows?: {
    id: string;
    badges?: string[];
    reason?: string;
    extra?: string;
    actions?: { action: string }[];
  }[];
}

const mine = { id: "helper", origin: "local", category: "engineering" };
const shared = { id: "hub.scribe", origin: "hub", category: "engineering" };
const P = "agents.personas";

const calls: [string, string, unknown][] = [];
const opened: string[] = [];

function page(data: Record<string, unknown>) {
  calls.length = 0;
  opened.length = 0;
  g.window = {
    open: (url: string) => opened.push(url),
    denShell: {
      t: (key: string) => key,
      api: async (method: string, url: string, body: unknown) => {
        calls.push([method, url, body]);
        return method === "GET" ? data : { ok: true, state: "pending" };
      },
      busyAction: async (_n: string, run: (h: object) => Promise<unknown>) =>
        run({}),
      openSettings: (pane: string) => opened.push(`settings:${pane}`),
      toast: () => undefined,
    },
  };
  g.document = {
    querySelector: () => ({}),
    getElementById: (id: string) => ({
      click: () => opened.push(`#${id}`),
      getAttribute: () => "false",
    }),
  };
}

const linked = (over: Record<string, unknown> = {}) => ({
  state: "ok",
  readAt: new Date(Date.now() - 4 * 60_000).toISOString(),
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
  ...over,
});

async function rows(data: Record<string, unknown>) {
  page(data);
  const out = (await personasShell({}, undefined)) as Row[];
  return Object.fromEntries(out.map((r) => [r.id, r]));
}

const actions = (r: Row | undefined, id: string) =>
  r?.rows?.find((x) => x.id === id)?.actions?.map((a) => a.action);

describe("2344: Settings, Personas: From Hub and In this Den", () => {
  it("groups them, with version and share chips and Open in Hub", async () => {
    const r = await rows({ personas: [mine, shared], hub: linked() });
    expect(r[`${P}|hub`].rows!.map((x) => x.id)).toEqual(["hub.scribe"]);
    expect(r[`${P}|den`].rows!.map((x) => x.id)).toEqual(["helper"]);
    const chips = r[`${P}|hub`].rows![0].badges!.join("");
    expect(chips).toContain('data-chip="version"');
    expect(chips).toContain('data-chip="share"');
    expect(actions(r[`${P}|hub`], "hub.scribe")).toEqual([
      `${P}|open|hub.scribe`,
      `${P}|menu|hub.scribe`,
    ]);
    expect(r[`${P}|hubhead`].status).toBe("pe.hub.readAt");
    expect(r[`${P}|hubhead`].buttons!.map((b) => b.action)).toEqual([
      `${P}|read`,
    ]);
    expect(r[P].buttons!.map((b) => b.action)).toEqual([
      `${P}|new`,
      `${P}|copyall`,
      `${P}|hubnew`,
    ]);
  });

  it("not linked: says so, with the way to link", async () => {
    const r = await rows({
      personas: [mine],
      hub: { state: "unlinked", personas: {} },
    });
    expect(r[`${P}|hubhead`].help).toBe("pe.hub.unlinked");
    expect(r[`${P}|hubhead`].buttons!.map((b) => b.action)).toEqual([
      `${P}|link`,
    ]);
    expect(r[`${P}|hub`]).toBeUndefined();
    expect(r[P].buttons!.map((b) => b.action)).toEqual([`${P}|new`]);
  });

  it("unreachable: keeps the copy, says so, with Try again", async () => {
    const r = await rows({
      personas: [shared],
      hub: linked({ state: "unreachable" }),
    });
    expect(r[`${P}|hubhead`]).toMatchObject({
      status: "pe.hub.unreachable",
      failed: true,
    });
    expect(r[`${P}|hubhead`].buttons!.map((b) => b.action)).toEqual([
      `${P}|read`,
    ]);
    expect(r[`${P}|hub`].rows).toHaveLength(1);
  });

  it("linked with nothing shared: says so", async () => {
    const r = await rows({ personas: [], hub: linked({ personas: {} }) });
    expect(r[`${P}|hub`]).toMatchObject({ empty: "pe.hub.empty", rows: [] });
  });

  it("a waiting mode or command offers Allow; an allowed one doesn't", async () => {
    const ask = { mode: "auto", allowedCommands: ["git"], allowed: false };
    const hub = linked();
    const one = hub.personas["hub.scribe"];
    let r = await rows({
      personas: [shared],
      hub: { ...hub, personas: { "hub.scribe": { ...one, ask } } },
    });
    expect(actions(r[`${P}|hub`], "hub.scribe")).toContain(
      `${P}|allow|hub.scribe`,
    );
    expect(r[`${P}|hub`].rows![0].extra).toContain('data-ask="waiting"');
    r = await rows({
      personas: [shared],
      hub: {
        ...hub,
        personas: { "hub.scribe": { ...one, ask: { ...ask, allowed: true } } },
      },
    });
    expect(actions(r[`${P}|hub`], "hub.scribe")).not.toContain(
      `${P}|allow|hub.scribe`,
    );
  });

  it("filters to one group", async () => {
    page({ personas: [mine, shared], hub: linked() });
    await personasShell({}, undefined);
    await personasAct(`${P}|filter`, {}, null, "den");
    const r = (await personasShell({}, undefined)) as Row[];
    expect(r.map((x) => x.id)).not.toContain(`${P}|hub`);
    expect(r.map((x) => x.id)).toContain(`${P}|den`);
    await personasAct(`${P}|filter`, {}, null, "all");
  });
});

describe("2344: the pane's actions", () => {
  it("Allow asks Den's held write and opens the bell", async () => {
    await rows({ personas: [shared], hub: linked() });
    await personasAct(`${P}|allow|hub.scribe`, {}, null);
    expect(calls.at(-1)).toEqual([
      "POST",
      "/api/approvals",
      { action: "persona_hub_allow", args: { id: "hub.scribe" } },
    ]);
    expect(opened).toEqual(["#den-bell"]);
  });

  it("Read now asks Den to read Hub, then redraws", async () => {
    await rows({ personas: [shared], hub: linked() });
    expect(await personasAct(`${P}|read`, {}, null)).toBe(true);
    expect(calls.at(-1)!.slice(0, 2)).toEqual([
      "POST",
      "/api/hub/personas/read",
    ]);
  });

  it("Open in Hub, New persona in Hub and Link to Hub go there", async () => {
    await rows({ personas: [shared], hub: linked() });
    await personasAct(`${P}|open|hub.scribe`, {}, null);
    await personasAct(`${P}|hubnew`, {}, null);
    await personasAct(`${P}|link`, {}, null);
    expect(opened).toEqual([
      "https://hub.example.test/acme/personas/rec_1",
      "https://hub.example.test/acme/personas/new",
      "settings:hub",
    ]);
  });

  it("each Copy to Hub refusal has its own message", () => {
    const keys = [
      "persona_exists",
      "persona_forbidden",
      "persona_invalid",
      "hub_unlinked",
      "hub_rejected",
      "hub_no_personas",
      "hub_unreachable",
    ].map(copyMessageKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(copyMessageKey("persona_exists")).toBe("pe.copy.persona_exists");
    expect(copyMessageKey("http_500")).toBe("pe.copy.hub_unreachable");
  });
});
