import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { recordedPersonaFields } from "../../../src/agents/persona-pin.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { syncAndReport } from "../../../src/hub-link/hub-persona-pane.js";
import { reportPersonaUse } from "../../../src/hub-link/hub-persona-use.js";
import { loadHubPersonas } from "../../../src/shared/agents/hub-personas.js";
import {
  removeRecord,
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

const HUB = { url: "https://hub.example.test", token: "t", company: "acme" };
const OTHER = { url: "https://other.example.test", token: "u" };
const MIN = 60_000;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2364-"));
  dirs.push(d);
  return d;
};

interface Sent {
  url: string;
  method: string;
  auth: string;
  body: { personas: { slug: string; version: number; agents: number }[] };
}

function hub(offered: Record<string, number> = {}, withIds = false) {
  const sent: Sent[] = [];
  const answer: { put: number | "down" } = { put: 200 };
  const f = (async (input: string | URL, init: RequestInit) => {
    const u = new URL(String(input));
    if (init.method === "PUT") {
      sent.push({
        url: String(input),
        method: init.method,
        auth: (init.headers as Record<string, string>).Authorization,
        body: JSON.parse(String(init.body)),
      });
      if (answer.put === "down") throw new Error("offline");
      return new Response("{}", { status: answer.put });
    }
    const rows = Object.entries(offered).map(([slug, version]) => ({
      slug,
      version,
      name: slug,
      summary: slug,
      ...(withIds ? { id: `id-${slug}` } : {}),
    }));
    if (u.pathname === "/api/personas")
      return Response.json({ personas: rows });
    const one = rows.find((r) => u.pathname === `/api/personas/${r.slug}`);
    return one
      ? Response.json({ ...one, body: `${one.slug} v${one.version}` })
      : new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, sent, answer };
}

async function read(
  dir: string,
  offered: Record<string, number>,
  at: { url: string; token: string; company?: string } = HUB,
) {
  await syncHubPersonas(dir, at, { fetch: hub(offered).f });
}

function agent(
  dir: string,
  id: string,
  slug: string,
  extra: Record<string, unknown> = {},
): void {
  const p = loadHubPersonas(dir).find((x) => x.id === `hub.${slug}`)!;
  writeRecord(dir, {
    id,
    ...recordedPersonaFields(p),
    runtime: "claude",
    workspace: "north",
    cwd: dir,
    session: { kind: "tmux", name: id },
    sessionName: id,
    startedAt: "2026-12-13T00:00:00.000Z",
    ...extra,
  } as unknown as AgentRecord);
}

const report = (
  dir: string,
  h: ReturnType<typeof hub>,
  now = 0,
  at: { url: string; token: string; company?: string } | null = HUB,
) => reportPersonaUse(dir, at, { fetch: h.f, now: () => now });

const lists = (h: ReturnType<typeof hub>) => h.sent.map((s) => s.body.personas);

describe("2364: the Den tells its Hub which Hub personas it uses", () => {
  it("sends one row per persona version, with how many agents use it", async () => {
    const dir = state();
    await read(dir, { reviewer: 3, tester: 1 });
    agent(dir, "ag-1", "reviewer");
    agent(dir, "ag-2", "reviewer");
    agent(dir, "ag-3", "tester");
    await read(dir, { reviewer: 4, tester: 1 });
    agent(dir, "ag-4", "reviewer");
    const h = hub();
    expect(await report(dir, h)).toBe("sent");
    expect(h.sent).toEqual([
      {
        url: "https://hub.example.test/api/personas-used",
        method: "PUT",
        auth: "Bearer t",
        body: {
          personas: [
            { slug: "reviewer", version: 3, agents: 2 },
            { slug: "reviewer", version: 4, agents: 1 },
            { slug: "tester", version: 1, agents: 1 },
          ],
        },
      },
    ]);
  });

  it("counts a stopped agent, which resumes with its persona, and not a test-bed agent", async () => {
    const dir = state();
    await read(dir, { reviewer: 1 });
    agent(dir, "ag-1", "reviewer");
    agent(dir, "ag-2", "reviewer", { stoppedAt: "2026-12-14T00:00:00.000Z" });
    agent(dir, "ag-3", "reviewer", { testBed: true });
    const h = hub();
    await report(dir, h);
    expect(lists(h)).toEqual([[{ slug: "reviewer", version: 1, agents: 2 }]]);
  });

  it("leaves out an agent whose persona text is not the kept Hub text", async () => {
    const dir = state();
    await read(dir, { reviewer: 1 });
    agent(dir, "ag-1", "reviewer");
    agent(dir, "ag-2", "reviewer", { personaHash: "not-the-kept-text" });
    const h = hub();
    await report(dir, h);
    expect(lists(h)).toEqual([[{ slug: "reviewer", version: 1, agents: 1 }]]);
  });

  it("leaves out other personas and another Hub's personas", async () => {
    const dir = state();
    await read(dir, { elsewhere: 1 }, OTHER);
    agent(dir, "ag-1", "elsewhere");
    await read(dir, { reviewer: 1 });
    agent(dir, "ag-2", "reviewer");
    writeRecord(dir, {
      id: "ag-3",
      persona: "reviewer",
      personaOrigin: "builtin",
      personaHash: "abc",
      runtime: "claude",
      workspace: "north",
      cwd: dir,
      session: { kind: "tmux", name: "ag-3" },
      sessionName: "ag-3",
      startedAt: "2026-12-13T00:00:00.000Z",
    } as unknown as AgentRecord);
    const h = hub();
    await report(dir, h);
    expect(lists(h)).toEqual([[{ slug: "reviewer", version: 1, agents: 1 }]]);
  });

  it("sends again only on a change, and an empty list when the last goes", async () => {
    const dir = state();
    await read(dir, { reviewer: 1 });
    agent(dir, "ag-1", "reviewer");
    const h = hub();
    await report(dir, h);
    expect(await report(dir, h, MIN)).toBe("same");
    agent(dir, "ag-2", "reviewer");
    await report(dir, h, 2 * MIN);
    removeRecord(dir, "ag-1");
    removeRecord(dir, "ag-2");
    await report(dir, h, 3 * MIN);
    expect(lists(h)).toEqual([
      [{ slug: "reviewer", version: 1, agents: 1 }],
      [{ slug: "reviewer", version: 1, agents: 2 }],
      [],
    ]);
  });

  it("sends an empty list at the start when no agent uses one", async () => {
    const h = hub();
    await report(state(), h);
    expect(lists(h)).toEqual([[]]);
  });

  it("sends nothing without a Hub, and sends again to a new one", async () => {
    const dir = state();
    const h = hub();
    expect(await report(dir, h, 0, null)).toBe("unlinked");
    expect(h.sent).toEqual([]);
    await report(dir, h);
    await report(dir, h, MIN, OTHER);
    expect(h.sent.map((s) => [new URL(s.url).host, s.auth])).toEqual([
      ["hub.example.test", "Bearer t"],
      ["other.example.test", "Bearer u"],
    ]);
  });

  it.each(["down" as const, 500, 404, 429])(
    "retries after %s, waiting longer each time",
    async (status) => {
      const dir = state();
      const h = hub();
      h.answer.put = status;
      expect(await report(dir, h, 0)).toBe("retry");
      expect(await report(dir, h, MIN - 1)).toBe("waiting");
      expect(await report(dir, h, MIN)).toBe("retry");
      expect(await report(dir, h, 2 * MIN)).toBe("waiting");
      h.answer.put = 200;
      expect(await report(dir, h, 3 * MIN)).toBe("sent");
      expect(h.sent).toHaveLength(3);
    },
  );

  it.each([400, 401, 403])(
    "after %s waits for the list or the token to change",
    async (status) => {
      const dir = state();
      await read(dir, { reviewer: 1 });
      const h = hub();
      h.answer.put = status;
      const lines: string[] = [];
      expect(
        await reportPersonaUse(dir, HUB, {
          fetch: h.f,
          now: () => 0,
          log: (l) => lines.push(l),
        }),
      ).toBe("refused");
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/\((\d{3}|rejected|forbidden|refused)\)/);
      expect(await report(dir, h, 999 * MIN)).toBe("waiting");
      await report(dir, h, 999 * MIN, { ...HUB, token: "new" });
      agent(dir, "ag-1", "reviewer");
      await report(dir, h, 999 * MIN);
      expect(h.sent).toHaveLength(3);
    },
  );

  it("a change is sent at once during a wait, and a failed one is not taken as sent", async () => {
    const dir = state();
    await read(dir, { reviewer: 1 });
    const h = hub();
    await report(dir, h, 0);
    agent(dir, "ag-1", "reviewer");
    h.answer.put = 500;
    await report(dir, h, 1);
    removeRecord(dir, "ag-1");
    h.answer.put = 200;
    expect(await report(dir, h, 2)).toBe("sent");
    expect(lists(h).at(-1)).toEqual([]);
  });

  it("the persona refresh sends the list after reading the personas", async () => {
    const dir = state();
    const h = hub({ reviewer: 2 }, true);
    await syncAndReport(dir, HUB, { fetch: h.f });
    agent(dir, "ag-1", "reviewer");
    await syncAndReport(dir, HUB, { fetch: h.f });
    expect(lists(h)).toEqual([
      [],
      [{ slug: "reviewer", version: 2, agents: 1 }],
    ]);
  });
});
