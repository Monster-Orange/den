import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createHash } from "crypto";
import { syncHubSkills } from "../../../src/hub-link/hub-skills.js";
import {
  allowHubSkill,
  hubSkillGrant,
  readHubSkills,
} from "../../../src/shared/agents/hub-skills-store.js";

const sha = (b: string) => createHash("sha256").update(b).digest("hex");
const HUB = { url: "https://hub.example.test", token: "t" };
const CODE = "a".repeat(64);

interface Offer {
  version: number;
  body: string;
  code?: boolean;
  broken?: boolean;
}

const row = (o: Offer) => ({
  skill: "acme:ours",
  version: o.version,
  codeHash: o.code ? CODE : null,
  codeApproved: o.code ? CODE : null,
  hasCode: !!o.code,
  from: [{ kind: "company" }],
  files: [{ path: "SKILL.md", sha256: sha(o.body), bytes: o.body.length }],
});

function hub() {
  const seen: (string | undefined)[] = [];
  const h = {
    seen,
    offers: [] as Offer[],
    recalled: [] as { skill: string; version: number }[],
    fetch: (async (u: string, init: RequestInit) => {
      if (u.includes("/files/")) {
        const o = h.offers.find((x) => !x.broken && u.endsWith(sha(x.body)));
        return new Response(o?.body ?? "", { status: o ? 200 : 404 });
      }
      const tag = (init.headers as Record<string, string>)["If-None-Match"];
      seen.push(tag);
      const now = `"${sha(JSON.stringify([h.offers, h.recalled]))}"`;
      if (tag === now) return new Response(null, { status: 304 });
      return Response.json(
        { skills: h.offers.map(row), recalled: h.recalled },
        { headers: { etag: now } },
      );
    }) as unknown as typeof fetch,
  };
  return h;
}

const V1 = { version: 1, body: "one\n" };
const V2 = { version: 2, body: "two\n" };

describe("2788: with Ask me first a new skill version waits for the person", () => {
  let d: string;
  beforeEach(() => {
    d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2788-ask-"));
  });
  afterEach(() => fs.rmSync(d, { recursive: true, force: true }));

  const sync = (h: ReturnType<typeof hub>, askFirst: boolean) =>
    syncHubSkills(d, HUB, { fetch: h.fetch, askFirst });
  const inUse = () => readHubSkills(d).skills.map((s) => s.version);
  const waiting = () => (readHubSkills(d).waiting ?? []).map((s) => s.version);

  async function onV1(next: Offer = V2) {
    const h = hub();
    h.offers = [V1];
    await sync(h, true);
    h.offers = [next];
    await sync(h, true);
    return h;
  }

  it("gives a skill seen for the first time", async () => {
    const h = hub();
    h.offers = [V1];
    await sync(h, true);
    expect([inUse(), waiting()]).toEqual([[1], []]);
  });

  it.each([
    ["text", V2],
    ["code Hub approved", { ...V2, code: true }],
  ])("keeps the version in use when the new one is %s", async (_, next) => {
    await onV1(next);
    expect([inUse(), waiting()]).toEqual([[1], [2]]);
  });

  it("holds the same version number with changed files", async () => {
    await onV1({ version: 1, body: "changed\n" });
    expect(readHubSkills(d).skills[0].files[0].sha256).toBe(sha(V1.body));
    expect(waiting()).toEqual([1]);
  });

  it("takes the new version once allowed, and keeps it", async () => {
    const h = await onV1();
    const grant = hubSkillGrant(readHubSkills(d).waiting![0]);
    expect(allowHubSkill(d, "acme:ours", grant)).toBe(true);
    expect([inUse(), waiting()]).toEqual([[2], []]);
    await sync(h, true);
    expect([inUse(), waiting()]).toEqual([[2], []]);
  });

  it("allows nothing when the waiting version changed since it was asked", async () => {
    const h = await onV1();
    const grant = hubSkillGrant(readHubSkills(d).waiting![0]);
    h.offers = [{ version: 3, body: "three\n" }];
    await sync(h, true);
    expect(allowHubSkill(d, "acme:ours", grant)).toBe(false);
    expect([inUse(), waiting()]).toEqual([[1], [3]]);
  });

  it("gives neither version when the one in use is recalled", async () => {
    const h = await onV1();
    h.offers = [{ version: 3, body: "three\n" }];
    h.recalled = [{ skill: "acme:ours", version: 1 }];
    await sync(h, true);
    expect([inUse(), waiting()]).toEqual([[], [3]]);
    await sync(h, true);
    h.offers = [{ version: 4, body: "four\n" }];
    await sync(h, true);
    expect([inUse(), waiting()]).toEqual([[], [4]]);
  });

  const BROKEN = { version: 3, body: "three\n", broken: true };
  const recall = (version: number) => ({ skill: "acme:ours", version });

  it("drops a waiting version Hub recalled, and refuses its Allow", async () => {
    const h = await onV1();
    const grant = hubSkillGrant(readHubSkills(d).waiting![0]);
    h.offers = [BROKEN];
    h.recalled = [recall(2)];
    await sync(h, true);
    expect([inUse(), waiting()]).toEqual([[1], []]);
    expect(allowHubSkill(d, "acme:ours", grant)).toBe(false);
  });

  it("still asks after both versions it had are recalled", async () => {
    const h = await onV1();
    h.offers = [BROKEN];
    h.recalled = [recall(1), recall(2)];
    await sync(h, true);
    expect([inUse(), waiting()]).toEqual([[], []]);
    await sync(h, true);
    h.offers = [{ version: 4, body: "four\n" }];
    await sync(h, true);
    expect([inUse(), waiting()]).toEqual([[], [4]]);
  });

  it("takes what waited when the setting goes back to auto", async () => {
    const h = await onV1();
    await sync(h, false);
    expect(h.seen.at(-1)).toBeUndefined();
    expect([inUse(), waiting()]).toEqual([[2], []]);
  });

  it("takes new versions at once by default", async () => {
    const h = hub();
    h.offers = [V1];
    await sync(h, false);
    h.offers = [V2];
    await sync(h, false);
    expect([inUse(), waiting()]).toEqual([[2], []]);
  });
});
