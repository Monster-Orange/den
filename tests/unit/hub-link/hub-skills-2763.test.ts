import { afterEach, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { offeredTo } from "../../../src/agents/hub-skill-delivery.js";
import { syncHubSkills } from "../../../src/hub-link/hub-skills.js";
import {
  hubSkillFile,
  offeredHubSkills,
  readHubSkills,
} from "../../../src/shared/agents/hub-skills-store.js";

const HUB = { url: "https://hub.example.test", token: "t", company: "acme" };
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2763-"));
  dirs.push(d);
  return d;
};

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function skill(
  name: string,
  version: number,
  files: Record<string, string> = { "SKILL.md": `${name} v${version}` },
) {
  return {
    skill: `acme:${name}`,
    version,
    draft: false,
    description: `${name} skill`,
    hasCode: false,
    codeHash: null,
    from: [{ kind: "company" }],
    files: Object.entries(files).map(([p, body]) => ({
      path: p,
      sha256: sha(body),
      bytes: Buffer.byteLength(body),
      code: false,
    })),
    bodies: Object.values(files),
  };
}

function hub(
  skills: ReturnType<typeof skill>[],
  opts: {
    status?: number;
    down?: boolean;
    recalled?: unknown[];
    tamper?: string;
    failFile?: { body: string; status: number };
  } = {},
) {
  const asked: string[] = [];
  const blobs = new Map<string, string>(
    skills.flatMap((s) => s.bodies.map((b) => [sha(b), b] as const)),
  );
  const f = (async (url: string) => {
    asked.push(String(url));
    if (opts.down) throw new TypeError("fetch failed");
    const u = new URL(String(url));
    if (u.pathname === "/api/skills")
      return new Response(
        JSON.stringify({
          skills: skills.map(({ bodies: _b, ...row }) => row),
          personas: [],
          recalled: opts.recalled ?? [],
        }),
        { status: opts.status ?? 200 },
      );
    const body = blobs.get(u.pathname.split("/").pop()!);
    if (body !== undefined && body === opts.failFile?.body)
      return new Response("{}", { status: opts.failFile.status });
    if (body === undefined) return new Response("{}", { status: 404 });
    return new Response(body === opts.tamper ? "something else" : body);
  }) as unknown as typeof fetch;
  return { fetch: f, asked };
}

const sync = (dir: string, h: ReturnType<typeof hub>) =>
  syncHubSkills(dir, HUB, { fetch: h.fetch });

const offered = (dir: string) =>
  offeredHubSkills(dir).map((s) => `${s.pack}:${s.name}@${s.version}`);

const read = (dir: string, name: string, file = "SKILL.md") =>
  fs.readFileSync(
    hubSkillFile(
      dir,
      offeredHubSkills(dir).find((s) => s.name === name)!,
      file,
    ),
    "utf-8",
  );

describe("issue 2763: company skills are fetched and kept", () => {
  it("asks once for everything this Den may use and keeps each file by its hash", async () => {
    const dir = state();
    const h = hub([skill("notes", 1, { "SKILL.md": "do", "ref/a.txt": "ay" })]);
    expect(await sync(dir, h)).toEqual({
      state: "ok",
      count: 1,
      skipped: [],
    });
    expect(new URL(h.asked[0]).search).toBe("");
    expect(offered(dir)).toEqual(["acme:notes@1"]);
    expect(read(dir, "notes")).toBe("do");
    expect(read(dir, "notes", "ref/a.txt")).toBe("ay");
  });

  it("doesn't fetch a file it already holds", async () => {
    const dir = state();
    await sync(dir, hub([skill("notes", 1)]));
    const again = hub([skill("notes", 1)]);
    await sync(dir, again);
    expect(again.asked).toHaveLength(1);
  });

  it("asks only whether the list changed, and keeps it on 304", async () => {
    const dir = state();
    const tags: (string | undefined)[] = [];
    const first = hub([skill("notes", 1)]);
    await syncHubSkills(dir, HUB, {
      fetch: (async (url: string, init: RequestInit) => {
        const res = await first.fetch(url, init);
        const headers = { etag: '"a"' };
        return new Response(await res.arrayBuffer(), { headers });
      }) as unknown as typeof fetch,
    });
    const again = await syncHubSkills(dir, HUB, {
      fetch: (async (_url: string, init: RequestInit) => {
        tags.push((init.headers as Record<string, string>)["If-None-Match"]);
        return new Response(null, { status: 304 });
      }) as unknown as typeof fetch,
    });
    expect(tags).toEqual(['"a"']);
    expect(again).toMatchObject({ state: "ok", count: 1 });
    expect(offered(dir)).toEqual(["acme:notes@1"]);
  });

  it("keeps the local copy while Hub is down, refused or broken", async () => {
    const dir = state();
    await sync(dir, hub([skill("notes", 1)]));
    for (const [h, result] of [
      [hub([], { down: true }), "unreachable"],
      [hub([], { status: 500 }), "unreachable"],
      [hub([], { status: 401 }), "rejected"],
      [hub([], { status: 403 }), "forbidden"],
    ] as const) {
      expect((await sync(dir, h)).state).toBe(result);
      expect(offered(dir)).toEqual(["acme:notes@1"]);
    }
  });

  it("stops offering a skill Hub no longer lists", async () => {
    const dir = state();
    await sync(dir, hub([skill("notes", 1), skill("gone", 1)]));
    await sync(dir, hub([skill("notes", 1)]));
    expect(offered(dir)).toEqual(["acme:notes@1"]);
  });

  it("offers nothing from a Hub with no skills, or once unlinked", async () => {
    const dir = state();
    await sync(dir, hub([skill("notes", 1)]));
    expect((await sync(dir, hub([], { status: 404 }))).state).toBe("none");
    expect(offered(dir)).toEqual([]);
    await sync(dir, hub([skill("notes", 1)]));
    expect((await syncHubSkills(dir, null)).state).toBe("unlinked");
    expect(offered(dir)).toEqual([]);
  });

  it("keeps the last good version when a file's hash is wrong", async () => {
    const dir = state();
    await sync(dir, hub([skill("notes", 1)]));
    const bad = await sync(
      dir,
      hub([skill("notes", 2)], { tamper: "notes v2" }),
    );
    expect(bad).toMatchObject({
      state: "ok",
      skipped: [{ skill: "acme:notes", why: "file_mismatch" }],
    });
    expect(offered(dir)).toEqual(["acme:notes@1"]);
    expect(read(dir, "notes")).toBe("notes v1");
  });

  it("never falls back to a recalled version", async () => {
    const dir = state();
    await sync(dir, hub([skill("notes", 1)]));
    await sync(
      dir,
      hub([skill("notes", 2)], {
        tamper: "notes v2",
        recalled: [{ skill: "acme:notes", version: 1 }],
      }),
    );
    expect(offered(dir)).toEqual([]);
  });

  it.each([
    [500, "unreachable"],
    [403, "forbidden"],
  ])(
    "a file answering %s still drops what the same answer recalled",
    async (status, state_) => {
      const dir = state();
      await sync(dir, hub([skill("a", 1)]));
      expect(offered(dir)).toEqual(["acme:a@1"]);
      const r = await sync(
        dir,
        hub([skill("b", 1)], {
          failFile: { body: "b v1", status },
          recalled: [{ skill: "acme:a", version: 1 }],
        }),
      );
      expect(r).toMatchObject({ state: state_ });
      expect(offered(dir)).toEqual([]);
    },
  );

  const files = (asked: string[]) => asked.filter((u) => u.includes("/files/"));

  const noAnswer = (rows: ReturnType<typeof skill>[]) => {
    const asked: string[] = [];
    const f = (async (url: string) => {
      asked.push(String(url));
      if (String(url).includes("/files/"))
        throw new DOMException("timed out", "TimeoutError");
      return new Response(
        JSON.stringify({
          skills: rows.map(({ bodies: _b, ...row }) => row),
          personas: [],
          recalled: [],
        }),
      );
    }) as unknown as typeof fetch;
    return { fetch: f, asked };
  };

  it("a file refused with 403 holds back only its own skill and a recalled one is still dropped", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1), skill("b", 1), skill("c", 1)]));
    const h = hub([skill("a", 2), skill("b", 2), skill("c", 2)], {
      failFile: { body: "a v2", status: 403 },
      recalled: [{ skill: "acme:c", version: 1 }],
    });
    const r = await sync(dir, h);
    expect(r).toMatchObject({ state: "forbidden" });
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@2", "acme:c@2"]);
  });

  it("a file timing out ends the downloads", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1), skill("b", 1)]));
    const h = noAnswer([skill("a", 2), skill("b", 2)]);
    const r = await syncHubSkills(dir, HUB, { fetch: h.fetch });
    expect(r).toMatchObject({ state: "unreachable" });
    expect(files(h.asked)).toHaveLength(1);
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@1"]);
  });

  it("a file that always answers 500 holds back only its own skill", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1), skill("b", 1)]));
    const h = hub([skill("a", 2), skill("b", 2), skill("c", 1)], {
      failFile: { body: "a v2", status: 500 },
    });
    const r = await sync(dir, h);
    expect(r).toMatchObject({ state: "unreachable" });
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@2", "acme:c@1"]);
  });

  it.each([405, 304])(
    "a file answering %s is a failed file, not an answer to the list: the held skills stay",
    async (status) => {
      const dir = state();
      await sync(dir, hub([skill("a", 1), skill("b", 1)]));
      const r = await sync(
        dir,
        hub([skill("a", 2), skill("b", 1)], {
          failFile: { body: "a v2", status },
        }),
      );
      expect(r).toMatchObject({ state: "unreachable" });
      expect(offered(dir)).toEqual(["acme:a@1", "acme:b@1"]);
    },
  );

  it("a skill held back by a failed file still takes the new audience, with the old text", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1)]));
    const narrowed = {
      ...skill("a", 2),
      from: [{ kind: "project", name: "shop", workspaces: ["shop"] }],
    };
    await sync(
      dir,
      hub([narrowed], { failFile: { body: "a v2", status: 500 } }),
    );
    const a = offeredHubSkills(dir).find((x) => x.name === "a");
    expect(a?.version).toBe(1);
    expect(a?.from).toEqual([
      { kind: "project", name: "shop", workspaces: ["shop"] },
    ]);
  });

  it("a round that has stopped still gives a skill with a new limit and a new file its new audience", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1), skill("b", 1)]));
    const narrowed = {
      ...skill("b", 2),
      from: [{ kind: "project", name: "shop", workspaces: ["shop"] }],
    };
    const h = noAnswer([skill("a", 2), narrowed]);
    await syncHubSkills(dir, HUB, { fetch: h.fetch });
    const b = offeredHubSkills(dir).find((x) => x.name === "b");
    expect(b?.version).toBe(1);
    expect(b?.from).toEqual([
      { kind: "project", name: "shop", workspaces: ["shop"] },
    ]);
  });

  const tagged = (h: ReturnType<typeof hub>): typeof fetch =>
    (async (url: string, init: RequestInit) => {
      const res = await h.fetch(url, init);
      return new Response(await res.arrayBuffer(), {
        status: res.status,
        headers: { etag: '"x"' },
      });
    }) as unknown as typeof fetch;

  it("a held back skill takes only the limit of the new row: its text, files and code flag stay the held copy's", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1)]));
    const withCode = {
      ...skill("a", 2, { "SKILL.md": "a v2", "run.sh": "echo" }),
      hasCode: true,
      codeHash: "h",
      draft: true,
      from: [{ kind: "project", name: "shop", workspaces: ["shop"] }],
    } as unknown as ReturnType<typeof skill>;
    await sync(
      dir,
      hub([withCode], { failFile: { body: "a v2", status: 500 } }),
    );
    const a = offeredHubSkills(dir).find((x) => x.name === "a")!;
    expect(a).toMatchObject({
      version: 1,
      hasCode: false,
      codeHash: null,
      draft: false,
    });
    expect(a.files.map((f) => f.path)).toEqual(["SKILL.md"]);
    expect(read(dir, "a")).toBe("a v1");
  });

  const shop = (name: string, ws: string) => [
    { kind: "project", name, workspaces: [ws] },
  ];
  const reach = (dir: string, ws: string) =>
    offeredTo(readHubSkills(dir), ws, { id: "builder", origin: "local" }).map(
      (x) => x.name,
    );
  const heldBack = async (
    dir: string,
    from: unknown[],
    ...rounds: unknown[][]
  ) => {
    await sync(
      dir,
      hub([{ ...skill("a", 1), from } as ReturnType<typeof skill>]),
    );
    for (const next of rounds)
      await sync(
        dir,
        hub([{ ...skill("a", 2), from: next } as ReturnType<typeof skill>], {
          failFile: { body: "a v2", status: 500 },
        }),
      );
  };

  it("held back: company to shop is offered in shop only", async () => {
    const dir = state();
    await heldBack(dir, [{ kind: "company" }], shop("shop", "shop"));
    expect(reach(dir, "shop")).toEqual(["a"]);
    expect(reach(dir, "blog")).toEqual([]);
  });

  it("held back: shop to company stays in shop only, over two failed rounds and a read from disk", async () => {
    const dir = state();
    await heldBack(
      dir,
      shop("shop", "shop"),
      [{ kind: "company" }],
      [{ kind: "company" }],
    );
    expect(reach(dir, "shop")).toEqual(["a"]);
    expect(reach(dir, "blog")).toEqual([]);
  });

  it("held back: shop to another project is offered nowhere until the new file arrives", async () => {
    const dir = state();
    await heldBack(dir, shop("shop", "shop"), shop("blog", "blog"));
    expect(reach(dir, "shop")).toEqual([]);
    expect(reach(dir, "blog")).toEqual([]);
    await sync(
      dir,
      hub([
        { ...skill("a", 2), from: shop("blog", "blog") } as ReturnType<
          typeof skill
        >,
      ]),
    );
    expect(reach(dir, "blog")).toEqual(["a"]);
    expect(readHubSkills(dir).skills[0]?.also).toBeUndefined();
  });

  it("a wider limit with no new file to fetch applies at once", async () => {
    const dir = state();
    await sync(
      dir,
      hub([
        { ...skill("a", 1), from: shop("shop", "shop") } as ReturnType<
          typeof skill
        >,
      ]),
    );
    await sync(dir, hub([skill("a", 1)]));
    expect(reach(dir, "blog")).toEqual(["a"]);
  });

  it("a recalled version is dropped even when its skill is held back by a failed file", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1)]));
    await sync(
      dir,
      hub([skill("a", 2)], {
        failFile: { body: "a v2", status: 500 },
        recalled: [{ skill: "acme:a", version: 1 }],
      }),
    );
    expect(offered(dir)).toEqual([]);
  });

  it("every file refused with 401 is still reported as rejected, from the first failure", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1), skill("b", 1)]));
    const rows = [skill("a", 2), skill("b", 2)];
    const asked: string[] = [];
    const f = (async (url: string) => {
      asked.push(String(url));
      if (String(url).includes("/files/"))
        return new Response("{}", { status: 401 });
      return new Response(
        JSON.stringify({
          skills: rows.map(({ bodies: _b, ...row }) => row),
          personas: [],
          recalled: [],
        }),
      );
    }) as unknown as typeof fetch;
    const r = await syncHubSkills(dir, HUB, { fetch: f });
    expect(r).toMatchObject({ state: "rejected" });
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@1"]);
  });

  it("no list tag is kept after a round that held something back, and one is after a clean round", async () => {
    const dir = state();
    await syncHubSkills(dir, HUB, { fetch: tagged(hub([skill("a", 1)])) });
    expect(readHubSkills(dir).etag).toBe('"x"');
    await syncHubSkills(dir, HUB, {
      fetch: tagged(
        hub([skill("a", 2)], { failFile: { body: "a v2", status: 500 } }),
      ),
    });
    expect(readHubSkills(dir).etag).toBeUndefined();
  });

  it("a file that always times out does not block the skills after it for good", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1), skill("b", 1), skill("c", 1)]));
    const rows = [skill("a", 2), skill("b", 2), skill("c", 2)];
    const asked: string[] = [];
    const f = (async (url: string) => {
      asked.push(String(url));
      const u = new URL(String(url));
      if (u.pathname === "/api/skills")
        return new Response(
          JSON.stringify({
            skills: rows.map(({ bodies: _b, ...row }) => row),
            personas: [],
            recalled: [],
          }),
        );
      const body = rows
        .flatMap((x) => x.bodies)
        .find((b) => sha(b) === u.pathname.split("/").pop());
      if (body === "a v2") throw new DOMException("timed out", "TimeoutError");
      return new Response(body);
    }) as unknown as typeof fetch;
    await syncHubSkills(dir, HUB, { fetch: f });
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@1", "acme:c@1"]);
    asked.length = 0;
    await syncHubSkills(dir, HUB, { fetch: f });
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@2", "acme:c@2"]);
    expect(files(asked).pop()).toContain(sha("a v2"));
    rows.pop();
    await syncHubSkills(dir, HUB, { fetch: f });
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@2"]);
  });

  it("after the downloads stop, a skill whose files are all held still follows the new list", async () => {
    const dir = state();
    await sync(dir, hub([skill("a", 1), skill("b", 1)]));
    const narrowed = {
      ...skill("b", 1),
      from: [{ kind: "project", name: "shop", workspaces: ["shop"] }],
    };
    const h = noAnswer([skill("a", 2), narrowed]);
    await syncHubSkills(dir, HUB, { fetch: h.fetch });
    const b = offeredHubSkills(dir).find((x) => x.name === "b");
    expect(b?.from).toEqual([
      { kind: "project", name: "shop", workspaces: ["shop"] },
    ]);
    expect(offered(dir)).toEqual(["acme:a@1", "acme:b@1"]);
  });

  it.each([
    ["a path out of the folder", { "SKILL.md": "x", "../up": "y" }],
    ["an absolute path", { "SKILL.md": "x", "/etc/thing": "y" }],
    ["no SKILL.md", { "readme.md": "x" }],
  ])("refuses a skill with %s", async (_what, files) => {
    const dir = state();
    const r = await sync(dir, hub([skill("bad", 1, files), skill("ok", 1)]));
    expect(r).toMatchObject({ skipped: [{ why: "bad_row" }] });
    expect(offered(dir)).toEqual(["acme:ok@1"]);
  });
});
